"""Offline procedural 2D placeholder generator and SDK asset pipeline facade (M11).

Generates original RGBA PNG sprite sheets/icons and 44.1 kHz PCM WAV audio clips
matching the 2D Canvas/WebGL renderer specifications without SWF/Ruffle, while
re-exporting runtime validation and catalog compilation from ``custom_assets``.
"""
from __future__ import annotations

import math
from pathlib import Path
import struct
import wave
import zlib

from bangbang.gameplay.tanks.custom_assets import (  # noqa: F401
    PNG_SIGNATURE,
    REQUIRED_ASSET_SPECS,
    build_asset_manifest,
    build_custom_catalogs,
    read_png_dimensions,
    sha256_file,
    validate_asset_manifest,
)


def _png_chunk(tag: bytes, payload: bytes) -> bytes:
    crc = zlib.crc32(tag + payload) & 0xFFFFFFFF
    return struct.pack(">I", len(payload)) + tag + payload + struct.pack(">I", crc)


def encode_rgba_png(width: int, height: int, pixels: bytearray) -> bytes:
    """Encode an RGBA byte buffer cleanly into a standard PNG."""
    stride = width * 4
    if len(pixels) != stride * height:
        raise ValueError("Pixel buffer size mismatch")
    rows = bytearray()
    for y in range(height):
        rows.append(0)  # Filter type 0 (None)
        rows.extend(pixels[y * stride : (y + 1) * stride])
    ihdr = struct.pack(">IIBBBBB", width, height, 8, 6, 0, 0, 0)
    idat = zlib.compress(bytes(rows), level=6)
    return PNG_SIGNATURE + _png_chunk(b"IHDR", ihdr) + _png_chunk(b"IDAT", idat) + _png_chunk(b"IEND", b"")


def _new_canvas(w: int, h: int) -> bytearray:
    return bytearray(w * h * 4)


def _blend_pixel(buf: bytearray, w: int, h: int, x: int, y: int, rgba: tuple[int, int, int, int]) -> None:
    if not (0 <= x < w and 0 <= y < h):
        return
    r, g, b, a = rgba
    if a <= 0:
        return
    idx = (y * w + x) * 4
    if a >= 255 or buf[idx + 3] == 0:
        buf[idx] = r
        buf[idx + 1] = g
        buf[idx + 2] = b
        buf[idx + 3] = a
        return
    inv = 255 - a
    buf[idx] = (r * a + buf[idx] * inv) // 255
    buf[idx + 1] = (g * a + buf[idx + 1] * inv) // 255
    buf[idx + 2] = (b * a + buf[idx + 2] * inv) // 255
    buf[idx + 3] = min(255, a + (buf[idx + 3] * inv) // 255)


def _fill_rect(buf: bytearray, w: int, h: int, x0: int, y0: int, rw: int, rh: int, rgba: tuple[int, int, int, int]) -> None:
    for y in range(max(0, y0), min(h, y0 + rh)):
        for x in range(max(0, x0), min(w, x0 + rw)):
            _blend_pixel(buf, w, h, x, y, rgba)


def _fill_circle(buf: bytearray, w: int, h: int, cx: float, cy: float, radius: float, rgba: tuple[int, int, int, int]) -> None:
    r2 = radius * radius
    x_min = max(0, int(math.floor(cx - radius)))
    x_max = min(w - 1, int(math.ceil(cx + radius)))
    y_min = max(0, int(math.floor(cy - radius)))
    y_max = min(h - 1, int(math.ceil(cy + radius)))
    for y in range(y_min, y_max + 1):
        dy = y - cy
        for x in range(x_min, x_max + 1):
            dx = x - cx
            if dx * dx + dy * dy <= r2:
                _blend_pixel(buf, w, h, x, y, rgba)


def _fill_oriented_box(
    buf: bytearray,
    w: int,
    h: int,
    cx: float,
    cy: float,
    half_len: float,
    half_wid: float,
    angle_rad: float,
    rgba: tuple[int, int, int, int],
) -> None:
    # Forward axis points North at angle_rad=0 -> (0, -1), rotated clockwise.
    fx, fy = math.sin(angle_rad), -math.cos(angle_rad)
    rx, ry = math.cos(angle_rad), math.sin(angle_rad)
    bound = int(math.ceil(math.hypot(half_len, half_wid))) + 2
    for y in range(max(0, int(cy - bound)), min(h, int(cy + bound) + 1)):
        dy = y - cy
        for x in range(max(0, int(cx - bound)), min(w, int(cx + bound) + 1)):
            dx = x - cx
            fwd = dx * fx + dy * fy
            side = dx * rx + dy * ry
            if abs(fwd) <= half_len and abs(side) <= half_wid:
                _blend_pixel(buf, w, h, x, y, rgba)


def _write_wav(path: Path, freq_hz: float, duration_s: float = 0.14) -> None:
    rate = 44100
    n_samples = int(rate * duration_s)
    frames = bytearray()
    for i in range(n_samples):
        env = max(0.0, 1.0 - (i / max(1, n_samples)))
        val = int(12000 * env * math.sin(2.0 * math.pi * freq_hz * i / rate))
        frames.extend(struct.pack("<h", max(-32767, min(32767, val))))
    with wave.open(str(path), "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(rate)
        wf.writeframes(bytes(frames))


def generate_placeholder_assets(
    asset_dir: Path,
    *,
    primary: tuple[int, int, int] = (52, 148, 230),
    accent: tuple[int, int, int] = (245, 185, 66),
    body_frames: int = 4,
    cannon_frames: int = 1,
) -> dict[str, str]:
    """Generate clean original procedural 2D tank sprites, icons, and WAV audio."""
    asset_dir.mkdir(parents=True, exist_ok=True)
    dark = (max(10, primary[0] // 2), max(10, primary[1] // 2), max(10, primary[2] // 2))
    hull_c = (*primary, 255)
    trim_c = (*accent, 255)
    dark_c = (*dark, 255)
    shadow_c = (0, 0, 0, 90)
    glow_c = (255, 255, 255, 220)

    # 1. Body 8-direction sheet (K*200 x 1600)
    bw, bh = body_frames * 200, 1600
    body_buf = _new_canvas(bw, bh)
    for row in range(8):
        angle = math.radians(row * 45.0)
        for col in range(body_frames):
            cx = col * 200 + 100
            cy = row * 200 + 100
            pulse = 2 if (col % 2 == 1) else 0
            _fill_oriented_box(body_buf, bw, bh, cx + 10, cy + 12, 46, 38, angle, shadow_c)
            _fill_oriented_box(body_buf, bw, bh, cx, cy, 48 + pulse, 40, angle, dark_c)
            _fill_oriented_box(body_buf, bw, bh, cx, cy, 40, 30, angle, hull_c)
            fx, fy = math.sin(angle), -math.cos(angle)
            _fill_circle(body_buf, bw, bh, cx + fx * 26, cy + fy * 26, 7, trim_c)
            _fill_circle(body_buf, bw, bh, cx, cy, 18, dark_c)
    (asset_dir / "body.png").write_bytes(encode_rgba_png(bw, bh, body_buf))

    # 2. Cannon rotate strip (N*200 x 200), pointing straight North (0 deg), no shadow
    cw, ch = cannon_frames * 200, 200
    can_buf = _new_canvas(cw, ch)
    for col in range(cannon_frames):
        cx = col * 200 + 100
        cy = 100
        recoil = col * 3
        _fill_rect(can_buf, cw, ch, cx - 7, cy - 58 + recoil, 14, 52, trim_c)
        _fill_rect(can_buf, cw, ch, cx - 9, cy - 62 + recoil, 18, 8, glow_c)
        _fill_circle(can_buf, cw, ch, cx, cy, 20, dark_c)
        _fill_circle(can_buf, cw, ch, cx, cy, 14, hull_c)
    (asset_dir / "cannon.png").write_bytes(encode_rgba_png(cw, ch, can_buf))

    # 3. Portrait (200x200)
    p_buf = _new_canvas(200, 200)
    _fill_circle(p_buf, 200, 200, 100, 100, 88, (*dark, 230))
    _fill_oriented_box(p_buf, 200, 200, 100, 108, 46, 36, math.radians(35), hull_c)
    _fill_rect(p_buf, 200, 200, 93, 44, 14, 54, trim_c)
    _fill_circle(p_buf, 200, 200, 100, 108, 18, dark_c)
    (asset_dir / "portrait.png").write_bytes(encode_rgba_png(200, 200, p_buf))

    # 4. Minimap micro (24x24)
    m_buf = _new_canvas(24, 24)
    _fill_circle(m_buf, 24, 24, 12, 12, 10, hull_c)
    _fill_circle(m_buf, 24, 24, 12, 12, 5, trim_c)
    (asset_dir / "micro.png").write_bytes(encode_rgba_png(24, 24, m_buf))

    # 5. Skill icons (50x50)
    for idx, fname in enumerate(("skill_basic.png", "skill_e.png", "skill_r.png", "skill_space.png", "skill_passive.png")):
        s_buf = _new_canvas(50, 50)
        _fill_rect(s_buf, 50, 50, 2, 2, 46, 46, dark_c)
        _fill_rect(s_buf, 50, 50, 5, 5, 40, 40, hull_c)
        _fill_circle(s_buf, 50, 50, 25, 25, 12 - idx, trim_c)
        _fill_circle(s_buf, 50, 50, 25, 25, 5, glow_c)
        (asset_dir / fname).write_bytes(encode_rgba_png(50, 50, s_buf))

    # 6. Bullet (64x64) & Explode (128x64)
    bul_buf = _new_canvas(64, 64)
    _fill_circle(bul_buf, 64, 64, 32, 32, 18, hull_c)
    _fill_circle(bul_buf, 64, 64, 32, 32, 9, trim_c)
    (asset_dir / "bullet.png").write_bytes(encode_rgba_png(64, 64, bul_buf))

    exp_buf = _new_canvas(128, 64)
    _fill_circle(exp_buf, 128, 64, 32, 32, 20, trim_c)
    _fill_circle(exp_buf, 128, 64, 96, 32, 28, hull_c)
    _fill_circle(exp_buf, 128, 64, 96, 32, 14, glow_c)
    (asset_dir / "explode.png").write_bytes(encode_rgba_png(128, 64, exp_buf))

    # 7. Audio
    _write_wav(asset_dir / "fire.wav", 520.0, 0.10)
    _write_wav(asset_dir / "hit.wav", 280.0, 0.14)

    return {
        "body": "assets/body.png",
        "cannon": "assets/cannon.png",
        "portrait": "assets/portrait.png",
        "micro": "assets/micro.png",
        "skill_basic": "assets/skill_basic.png",
        "skill_e": "assets/skill_e.png",
        "skill_r": "assets/skill_r.png",
        "skill_space": "assets/skill_space.png",
        "skill_passive": "assets/skill_passive.png",
        "bullet": "assets/bullet.png",
        "explode": "assets/explode.png",
        "fire": "assets/fire.wav",
        "hit": "assets/hit.wav",
    }
