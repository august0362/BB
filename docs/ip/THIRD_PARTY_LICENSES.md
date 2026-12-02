# Third-Party Open-Source & Runtime Licenses Inventory

**Audit Date:** 2026-12-02  
**Scope:** All third-party open-source packages, WASM emulators, bundled native runtimes, compiler runtimes, and build-time toolchains present in the Bang Bang workspace.

> [!IMPORTANT]
> The repository currently has **no root `LICENSE` or `NOTICE` file**. Only three license files exist outside `client/node_modules/`:
> 1. [`assets/html5/vendor_m82/ruffle-0.7.1/LICENSE_MIT`](file:///C:/Users/admin/Desktop/File%20All/Demo%20project/Project/Bang%20Bang/assets/html5/vendor_m82/ruffle-0.7.1/LICENSE_MIT)
> 2. [`assets/html5/vendor_m82/ruffle-0.7.1/LICENSE_APACHE`](file:///C:/Users/admin/Desktop/File%20All/Demo%20project/Project/Bang%20Bang/assets/html5/vendor_m82/ruffle-0.7.1/LICENSE_APACHE)
> 3. [`runtime/python/LICENSE.txt`](file:///C:/Users/admin/Desktop/File%20All/Demo%20project/Project/Bang%20Bang/runtime/python/LICENSE.txt)

---

## 1. Shipped / Runtime Third-Party Components

| Component | Path | Version | License | Commercial Use | Reuse Status | Attribution & Redistribution Obligations |
|---|---|---|---|---|---|---|
| **Ruffle (`@ruffle-rs/ruffle`)** | `assets/html5/vendor_m82/ruffle-0.7.1/` (8 files) | `0.7.1` (`package.json`), runtime pin `0.7.1+2026-10-07` (`swf_movie_host.js:18`) | Dual-licensed **`MIT OR Apache-2.0`** | Permitted (under MIT or Apache-2.0) | **RETIRE** (code legal, but only exists to render Sixcube `.swf` assets) | Retain `LICENSE_MIT` & `LICENSE_APACHE`. If distributing under Apache-2.0 and if the `"M84 load-cancellation build"` (`2026-10-07`, `ruffle.js` SHA-256 `a4f9c0ab...`) includes local modifications to upstream Ruffle, Apache-2.0 §4(b) requires prominent modification notices and §4(d) requires retaining upstream `NOTICE`. Removing `.swf` movies allows removing Ruffle entirely. |
| **CPython Windows Embeddable Runtime** | `runtime/python/` (35 files) | Python **`3.13.15`** (x64) | **`PSF-2.0`** (+ historical BeOpen/CNRI/CWI, `0BSD` for docs) | Permitted | **LICENSE** (keep notices) | Retain `runtime/python/LICENSE.txt` (645 lines) verbatim. If Python itself is modified, summarize changes per PSF-2.0 §3; do not use PSF trademarks for endorsement (§7). |
| **OpenSSL 3.x (`libcrypto-3.dll`, `libssl-3.dll`)** | `runtime/python/` | Bundled with CPython 3.13.15 | **`Apache-2.0`** | Permitted | **LICENSE** (add explicit NOTICE) | Retain Apache-2.0 license text & OpenSSL attribution in distribution notices. |
| **SQLite (`sqlite3.dll`, `_sqlite3.pyd`)** | `runtime/python/` | Bundled with CPython 3.13.15 | **Public Domain** | Permitted | **KEEP** | No legal attribution required; recommended to list in `THIRD_PARTY_NOTICES.txt`. |
| **libffi (`libffi-8.dll`)** | `runtime/python/` | Bundled with CPython 3.13.15 | **`MIT`** | Permitted | **LICENSE** | Notice already present in `runtime/python/LICENSE.txt:364-385`. |
| **bzip2 / libbzip2 (`_bz2.pyd`), zlib, Expat, XZ/lzma, mpdecimal** | `runtime/python/` | Bundled with CPython 3.13.15 | Permissive (`bzip2 BSD-like`, `zlib`, `MIT`, `0BSD`) | Permitted | **LICENSE** | Retain `runtime/python/LICENSE.txt` and ensure full notice coverage if packaging standalone frozen executables. |
| **Microsoft Visual C++ Redistributable (`vcruntime140.dll`, `vcruntime140_1.dll`)** | `runtime/python/` | Bundled with CPython 3.13.15 | **Microsoft Distributable Code** (proprietary redistributable) | Permitted on Windows only | **LICENSE** | `runtime/python/LICENSE.txt:281-318`: only redistribute on Microsoft Windows OS platforms, do not alter copyright notices or imply endorsement, and pass through protective terms. |
| **MinGW-w64 / GCC C++ Runtime (`libgcc`, `libstdc++`, `libwinpthread`)** | Statically linked inside `server/native/bb_geometry.dll` & `_bb_checkpoint.pyd` | GCC `13-posix` (`build_manifest.json`) | **GPLv3 + GCC Runtime Library Exception 3.1**; MinGW-w64 (`ZPL-2.1` / `Public Domain`); `winpthreads` (`MIT` / `BSD`) | Permitted (RLE 3.1 exempts compiled output from GPL when built with standard GCC) | **VERIFY** | Rebuild `geometry.cpp` and `checkpoint.cpp` in clean project CI (removing `/opt/codex/runtimes/...` provenance gap) and include MinGW-w64 / `winpthreads` MIT/BSD license notices when distributing Windows binaries. |

---

## 2. Build-Time & Offline Tooling Dependencies (Not Shipped in Runtime)

### 2.1 Frontend Build Toolchain (`client/package.json` & `client/package-lock.json`)
- **Runtime `dependencies`:** **0 packages** (`client/dist/` bundles only project JS/TS/CSS).
- **Direct `devDependencies`:**
  - `vite`: `6.4.6` (`^6.2.0`) — **`MIT`**
  - `typescript`: `5.9.3` (`^5.8.0`) — **`Apache-2.0`**
- **Transitive `devDependencies` (65 total locked packages):**
  - **62 × `MIT`:** `esbuild@0.25.12` (+ 26 `@esbuild/*` platform binaries), `rollup@4.69.2` (+ 28 `@rollup/rollup-*` platform binaries), `@types/estree@1.0.11`, `fdir@6.5.0`, `fsevents@2.3.3`, `nanoid@3.3.20`, `picomatch@4.0.7`, `postcss@8.5.34`, `tinyglobby@0.2.17`.
  - **1 × `ISC`:** `picocolors@1.1.1`.
  - **1 × `BSD-3-Clause`:** `source-map-js@1.3.0`.
  - **1 × `Apache-2.0`:** `typescript@5.9.3`.
- **Obligations:** None for end-user runtime distribution as long as `client/node_modules/` is excluded from shipped packages.

### 2.2 Offline Balance & Analysis Dependencies (`tools/balance/` only)
- **Not imported or shipped by `server/` or `client/`** (`runtime/python/python313._pth` isolates the portable runtime from system site-packages).
- **Observed external Python imports:**
  - `numpy` (`b_formula.py`, `b_calibration.py`) — `BSD-3-Clause` (unpinned; no `requirements.txt` / `pyproject.toml`).
  - `scikit-learn` (`b_formula.py`: `Ridge`) — `BSD-3-Clause` (unpinned).
  - `kaggle` (`kaggle_workflow.py`: `KaggleApi`) — `Apache-2.0` (unpinned).
- **Test Runner:** `pytest` (used in `tests/`, `MIT`, dev-only).

---

## 3. Compliance Gaps & Action Items

1. **No Project License or `THIRD_PARTY_NOTICES.txt`:** Before any external or commercial distribution of an original successor, add an explicit `THIRD_PARTY_NOTICES.txt` consolidating Ruffle (if still present), Python `PSF-2.0`, OpenSSL `Apache-2.0`, `libffi`, `bzip2`, `winpthreads`, and Microsoft Distributable Code notices.
2. **Ruffle `0.7.1+2026-10-07` Modification Check:** Verify whether the pinned `"M84 load-cancellation build"` contains patches relative to upstream `@ruffle-rs/ruffle` `0.7.1`. Once `.swf` movies are eliminated, remove `assets/html5/vendor_m82/ruffle-0.7.1/` completely.
3. **Native C++ Clean Rebuild:** Recompile `server/native/geometry.cpp` and `checkpoint.cpp` inside the project's own CI/toolchain (with documented MSVC or MinGW-w64 attribution) rather than shipping prebuilt binaries whose `build_manifest.json` references external `/opt/codex/runtimes/...` paths.
4. **Offline Tooling Manifest:** Add a minimal `tools/balance/requirements-dev.txt` pinning `numpy`, `scikit-learn`, and `kaggle` versions if `tools/balance/` is maintained long-term.
