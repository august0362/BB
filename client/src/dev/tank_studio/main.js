/**
 * Main controller for Bang Bang Developer Tank Studio (/dev/tank-studio/).
 */
import { NativeEffectClock } from '../../rendering/effect_timeline.js';
import { PracticeController } from './practice_controller.js';
import { SongokuPreview } from './songoku_preview.js';
import { LuffyPreview } from './luffy_preview.js';
import { renderInspector } from './inspector_panel.js';
import {
  StudioAssetHost,
  buildTankEffectItems,
  drawBackdrop,
  drawCollisionCircle,
  drawPivotCrosshair,
  drawTankPart,
  effectTotalFrames,
  renderEffectStage,
  resolveAppearanceParts,
} from './sprite_renderer.js';

const $ = (id) => document.getElementById(id);

const host = new StudioAssetHost();
const songokuPreview = new SongokuPreview(host);
const luffyPreview = new LuffyPreview(host);
const practice = new PracticeController(host, {
  onSnapshot: (snapshot) => renderPracticeHud(luffyPreview.practiceSnapshot(songokuPreview.practiceSnapshot(snapshot))),
  onError: (msg) => showOverlayMsg(msg),
});

const state = {
  roster: null,
  filtered: [],
  selectedSlug: null,
  detail: null,
  mode: 'sprite', // 'sprite' | 'effects' | 'practice'
  inspTab: 'overview',
  externalId: null,
  partFilter: 'combined',
  motionState: 'idle',
  backdrop: 'grid',
  bodyAngle: 0,
  cannonAngle: 0,
  zoom: 1.25,
  autoRotate: false,
  mouseAim: true,
  showPivot: true,
  showCollision: true,
  showBbox: false,
  lastFireTriggerAt: null,
  effectItems: [],
  effectIndex: 0,
  fxPlaying: true,
  fxLoop: true,
  fxSpeed: 1,
  fxFrame: 0,
  fxLastStepAt: performance.now(),
  fxClock: new NativeEffectClock(),
  draggingCanvas: false,
};

function showOverlayMsg(msg) {
  const box = $('stage-overlay-msg');
  if (!msg) {
    box.classList.add('hidden');
    box.textContent = '';
    return;
  }
  box.textContent = msg;
  box.classList.remove('hidden');
}

async function fetchJson(url) {
  const res = await fetch(url, { cache: 'no-store' });
  if (!res.ok) throw new Error(`HTTP ${res.status} loading ${url}`);
  return res.json();
}

function applyBrowserFilters() {
  const q = ($('tank-search').value || '').trim().toLowerCase();
  const role = $('role-filter').value;
  const status = $('status-filter').value;
  const all = state.roster?.tanks || [];
  state.filtered = all.filter((t) => {
    if (role !== 'all' && t.role !== role) return false;
    if (status === 'active' && (t.origin !== 'legacy' || t.retired)) return false;
    if (status === 'retired' && !t.retired) return false;
    if (status === 'custom' && t.origin !== 'original') return false;
    if (q) {
      const hay = `${t.name} ${t.slug} ${t.tankId}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
  $('browser-count').textContent = `${state.filtered.length} / ${all.length}`;
  renderTankList();
}

function renderTankList() {
  const listEl = $('tank-list');
  listEl.replaceChildren();
  for (const tank of state.filtered) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `tank-item${tank.slug === state.selectedSlug ? ' active' : ''}`;
    btn.dataset.slug = tank.slug;
    btn.dataset.tankId = String(tank.tankId);

    const img = document.createElement('img');
    img.className = 'tank-thumb';
    img.alt = tank.name;
    img.loading = 'lazy';
    if (tank.portraitUrl) img.src = tank.portraitUrl;

    const body = document.createElement('div');
    body.className = 'tank-item-body';
    const title = document.createElement('div');
    title.className = 'tank-item-title';
    const nameSpan = document.createElement('span');
    nameSpan.className = 'tank-item-name';
    nameSpan.textContent = tank.name;
    const dot = document.createElement('span');
    dot.className = `val-dot ${tank.validationStatus}`;
    dot.title = tank.validationStatus;
    title.append(nameSpan, dot);

    const sub = document.createElement('div');
    sub.className = 'tank-item-sub';
    const tag = tank.retired ? 'retired' : tank.origin === 'original' ? tank.status : 'active';
    sub.textContent = `${tank.tankId} · ${tank.slug} · ${tank.role} · ${tag}`;
    body.append(title, sub);
    btn.append(img, body);
    btn.addEventListener('click', () => selectTank(tank.slug));
    listEl.appendChild(btn);
  }
}

async function selectTank(slug) {
  if (!slug) return;
  state.selectedSlug = slug;
  renderTankList();
  showOverlayMsg('');
  try {
    const [detail] = await Promise.all([
      fetchJson(`/api/dev/tank-studio/tanks/${encodeURIComponent(slug)}`),
      host.ensureCatalog().then(() => {
        $('studio-catalog-status').textContent = 'Catalog: ready';
      }).catch(() => {
        $('studio-catalog-status').textContent = 'Catalog: manifest fallback';
      }),
    ]);
    state.detail = detail;
    songokuPreview.select(detail);
    luffyPreview.select(detail);
    const t = detail.tank;
    $('selected-name').textContent = t.name;
    if (t.portraitUrl) $('selected-portrait').src = t.portraitUrl;
    else $('selected-portrait').removeAttribute('src');
    const chip = $('selected-badge');
    chip.className = `badge-chip ${t.retired ? 'retired' : t.origin === 'original' ? 'custom' : ''}`;
    chip.textContent = t.retired ? 'Retired (Inspect)' : t.origin === 'original' ? 'Custom M11' : 'Active';
    $('selected-meta').textContent = `ID ${t.tankId} · slug: ${t.slug} · ${t.role} / ${t.school} · Ext ${detail.appearances?.default || 0}`;

    // Appearance selector
    const appSel = $('appearance-select');
    appSel.replaceChildren();
    for (const opt of detail.appearances?.options || []) {
      const o = document.createElement('option');
      o.value = String(opt.externalId);
      o.textContent = opt.label;
      appSel.appendChild(o);
    }
    state.externalId = detail.appearances?.default || null;
    if (state.externalId) appSel.value = String(state.externalId);

    await host.preloadTankAppearance(state.externalId, detail);
    rebuildEffectList();
    renderActiveInspector();

    if (state.mode === 'practice') {
      await practice.start(detail, state.externalId);
    }
  } catch (err) {
    showOverlayMsg(err.message);
  }
}

function rebuildEffectList(selectSemanticKey = null) {
  if (!state.detail) return;
  state.effectItems = buildTankEffectItems(state.detail, host.catalog, state.externalId);
  const sel = $('effect-select');
  sel.replaceChildren();
  state.effectItems.forEach((item, idx) => {
    const o = document.createElement('option');
    o.value = String(idx);
    o.textContent = item.label + (item.supported ? '' : ' [Unavailable]');
    sel.appendChild(o);
  });
  let targetIdx = 0;
  if (selectSemanticKey) {
    const found = state.effectItems.findIndex((i) => i.asset?.semanticKey === selectSemanticKey);
    if (found >= 0) targetIdx = found;
  }
  selectEffectIndex(targetIdx);
}

function selectEffectIndex(idx) {
  state.effectIndex = Math.max(0, Math.min(state.effectItems.length - 1, idx));
  $('effect-select').value = String(state.effectIndex);
  state.fxFrame = 0;
  state.fxLastStepAt = performance.now();
  const item = state.effectItems[state.effectIndex];
  const audioEl = $('fx-audio-player');
  if (item?.kind === 'audio' && item.url) {
    audioEl.src = item.url;
    audioEl.classList.remove('hidden');
  } else {
    audioEl.pause();
    audioEl.removeAttribute('src');
    audioEl.classList.add('hidden');
  }
  $('fx-status-note').textContent = item?.note || '';
  updateFxReadout();
}

function updateFxReadout() {
  const item = state.effectItems[state.effectIndex];
  const total = effectTotalFrames(item);
  $('fx-frame-readout').textContent = total > 0 ? `Frame ${(state.fxFrame % total) + 1} / ${total}` : 'Frame 0 / 0';
}

function renderActiveInspector() {
  renderInspector($('inspector-body'), state.detail, state.inspTab, {
    onPreviewAsset: (assetItem) => {
      switchMode('effects');
      rebuildEffectList(assetItem.semanticKey);
      if (assetItem.mediaKind === 'audio') {
        const audioEl = $('fx-audio-player');
        audioEl.play?.().catch(() => null);
      }
    },
  });
}

function renderPracticeHud(snap) {
  if (!snap) return;
  const p = snap.player;
  const vitals = $('practice-vitals');
  vitals.replaceChildren();
  const hpSpan = document.createElement('span');
  hpSpan.textContent = `HP: ${Math.ceil(p.hp)} / ${Math.ceil(p.maxHp)}${p.shield ? ` (+${p.shield} Shield)` : ''}`;
  vitals.appendChild(hpSpan);
  if (p.hasMpBar) {
    const mpSpan = document.createElement('span');
    mpSpan.textContent = `MP: ${p.mp} / ${p.maxMp}`;
    vitals.appendChild(mpSpan);
  }
  const spdSpan = document.createElement('span');
  spdSpan.textContent = `Speed: ${p.speed} · Ext: ${p.activeExternalId}`;
  vitals.appendChild(spdSpan);
  if (p.castPrep) {
    const prepSpan = document.createElement('span');
    prepSpan.textContent = `Cast Prep: ${p.castPrep.skillId} (${p.castPrep.remainingMs}ms)`;
    vitals.appendChild(prepSpan);
  }

  const buffsEl = $('practice-buffs');
  buffsEl.replaceChildren();
  for (const b of p.buffs || []) {
    const pill = document.createElement('span');
    pill.className = 'buff-pill';
    pill.textContent = `${b.desc} #${b.templateId} (${Math.ceil(b.remainingMs / 100) / 10}s)`;
    buffsEl.appendChild(pill);
  }

  const hotbar = $('practice-hotbar');
  hotbar.replaceChildren();
  const iconMap = new Map((state.detail?.skills || []).map((s) => [s.skillId, s.iconUrl]));
  for (const slot of p.slots || []) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `skill-slot-btn${slot.readyInMs > 0 || slot.sealed ? ' on-cd' : ''}`;
    btn.dataset.slot = String(slot.slot);
    const iconUrl = iconMap.get(slot.skillId);
    if (iconUrl) {
      const img = document.createElement('img');
      img.src = iconUrl;
      img.alt = slot.name;
      btn.appendChild(img);
    }
    const textWrap = document.createElement('div');
    const title = document.createElement('div');
    title.className = 'asset-filename';
    title.textContent = `[${slot.slotKey.toUpperCase()}] ${slot.name}`;
    const sub = document.createElement('div');
    sub.className = 'asset-sub';
    const parts = [
      slot.readyInMs > 0 ? `CD ${(slot.readyInMs / 1000).toFixed(1)}s` : 'Ready',
      slot.maxCharges ? `${slot.charges}/${slot.maxCharges}` : null,
      slot.range ? `R:${slot.range}` : null,
    ].filter(Boolean);
    sub.textContent = parts.join(' · ');
    textWrap.append(title, sub);
    btn.appendChild(textWrap);
    btn.addEventListener('mouseenter', () => {
      practice.hoveredSlot = slot.slot;
    });
    btn.addEventListener('mouseleave', () => {
      if (practice.hoveredSlot === slot.slot) practice.hoveredSlot = null;
    });
    btn.addEventListener('click', () => {
      if (slot.slot === 0) practice.fireBasic();
      else practice.castSlot(slot.slot);
    });
    hotbar.appendChild(btn);
  }

  const evEl = $('practice-events');
  evEl.replaceChildren();
  for (const ev of [...(snap.events || [])].reverse().slice(0, 8)) {
    const line = document.createElement('div');
    line.textContent = `[${ev.timeMs}ms] ${ev.kind}: ${JSON.stringify(ev)}`;
    evEl.appendChild(line);
  }
}

async function switchMode(nextMode) {
  if (state.mode === nextMode) return;
  const prev = state.mode;
  state.mode = nextMode;
  for (const btn of document.querySelectorAll('.mode-tab')) {
    const active = btn.dataset.mode === nextMode;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-selected', String(active));
  }
  $('controls-sprite').classList.toggle('hidden', nextMode !== 'sprite');
  $('controls-effects').classList.toggle('hidden', nextMode !== 'effects');
  $('controls-practice').classList.toggle('hidden', nextMode !== 'practice');
  $('practice-hud').classList.toggle('hidden', nextMode !== 'practice');
  showOverlayMsg('');

  if (prev === 'practice') {
    practice.detachKeyboard();
    await practice.stop();
  }
  if (nextMode === 'practice') {
    practice.attachKeyboard();
    if (state.detail) {
      await practice.start(state.detail, state.externalId);
    }
  }
}

function resizeCanvas(canvas) {
  const rect = canvas.parentElement.getBoundingClientRect();
  const w = Math.max(320, Math.floor(rect.width));
  const practiceHudH = state.mode === 'practice' ? $('practice-hud').offsetHeight || 130 : 0;
  const h = Math.max(240, Math.floor(rect.height - practiceHudH));
  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w;
    canvas.height = h;
  }
  return { w, h };
}

function renderLoop(now) {
  const canvas = $('studio-canvas');
  const ctx = canvas.getContext('2d');
  const { w, h } = resizeCanvas(canvas);

  if (state.mode === 'sprite') {
    if (state.autoRotate) {
      state.bodyAngle = (state.bodyAngle + 0.8) % 360;
      state.cannonAngle = (state.cannonAngle + 1.5) % 360;
      $('body-angle').value = String(Math.round(state.bodyAngle));
      $('cannon-angle').value = String(Math.round(state.cannonAngle));
      $('body-angle-val').textContent = `${Math.round(state.bodyAngle)}°`;
      $('cannon-angle-val').textContent = `${Math.round(state.cannonAngle)}°`;
    }
    drawBackdrop(ctx, w, h, state.backdrop);
    const parts = luffyPreview.parts(state.externalId) || songokuPreview.parts(state.externalId)
      || resolveAppearanceParts(host.catalog, state.detail, state.externalId);
    const cx = w / 2;
    const cy = h / 2;
    const zoom = luffyPreview.zoom(cx, cy, songokuPreview.zoom(cx, cy, state.externalId, state.zoom, now));
    const moving = state.motionState === 'move';
    const fireAge = state.motionState === 'fire'
      ? (now % 650)
      : state.lastFireTriggerAt != null
        ? now - state.lastFireTriggerAt
        : null;

    luffyPreview.aura(ctx, cx, cy, zoom, now);
    let box = { w: 0, h: 0 };
    if (state.partFilter !== 'cannon' && parts.body) {
      const r = drawTankPart(ctx, host, parts.body, cx, cy, state.bodyAngle, now, { moving, zoom });
      box = { w: Math.max(box.w, r.w), h: Math.max(box.h, r.h) };
    }
    if (state.partFilter !== 'body' && parts.cannon) {
      const r = drawTankPart(ctx, host, parts.cannon, cx, cy, state.cannonAngle, now, { fireAgeMs: fireAge, zoom });
      box = { w: Math.max(box.w, r.w), h: Math.max(box.h, r.h) };
    }
    songokuPreview.draw(ctx, cx, cy, state.externalId, state.cannonAngle, zoom, now);
    luffyPreview.draw(ctx, cx, cy, state.externalId, state.cannonAngle, zoom, now);

    if (state.showBbox && box.w > 0 && box.h > 0) {
      ctx.save();
      ctx.strokeStyle = '#f59e0b';
      ctx.lineWidth = 1.25;
      ctx.setLineDash([4, 3]);
      ctx.strokeRect(cx - (box.w * zoom) / 2, cy - (box.h * zoom) / 2, box.w * zoom, box.h * zoom);
      ctx.restore();
    }
    if (state.showCollision) drawCollisionCircle(ctx, cx, cy, 36, zoom);
    if (state.showPivot) drawPivotCrosshair(ctx, cx, cy);
  } else if (state.mode === 'effects') {
    const item = state.effectItems[state.effectIndex];
    const total = effectTotalFrames(item);
    if (state.fxPlaying && total > 1) {
      const baseMs = item.sequence?.frameMs || item.part?.animation?.nominalTickMs || 41.67;
      const stepMs = Math.max(16, baseMs / Math.max(0.1, state.fxSpeed));
      if (now - state.fxLastStepAt >= stepMs) {
        const steps = Math.floor((now - state.fxLastStepAt) / stepMs);
        state.fxLastStepAt += steps * stepMs;
        const next = state.fxFrame + steps;
        if (!state.fxLoop && next >= total) {
          state.fxFrame = total - 1;
          state.fxPlaying = false;
          $('btn-fx-play').textContent = 'Play';
        } else {
          state.fxFrame = next % total;
        }
        updateFxReadout();
      }
    }
    renderEffectStage(ctx, host, w, h, item, state.fxFrame, {
      backdrop: state.backdrop,
      zoom: state.zoom,
      showPivot: state.showPivot,
      showBbox: state.showBbox,
    });
  } else if (state.mode === 'practice') {
    practice.render(ctx, w, h);
  }

  requestAnimationFrame(renderLoop);
}

function wireEvents() {
  $('tank-search').addEventListener('input', applyBrowserFilters);
  $('role-filter').addEventListener('change', applyBrowserFilters);
  $('status-filter').addEventListener('change', applyBrowserFilters);
  $('btn-refresh-roster').addEventListener('click', loadRoster);

  for (const btn of document.querySelectorAll('.mode-tab')) {
    btn.addEventListener('click', () => switchMode(btn.dataset.mode));
  }
  for (const btn of document.querySelectorAll('.insp-tab')) {
    btn.addEventListener('click', () => {
      state.inspTab = btn.dataset.tab;
      for (const other of document.querySelectorAll('.insp-tab')) {
        other.classList.toggle('active', other === btn);
      }
      renderActiveInspector();
    });
  }

  $('appearance-select').addEventListener('change', async (e) => {
    state.externalId = Number(e.target.value) || null;
    await host.preloadTankAppearance(state.externalId, state.detail);
    rebuildEffectList();
  });
  $('part-filter').addEventListener('change', (e) => { state.partFilter = e.target.value; });
  $('motion-state').addEventListener('change', (e) => { state.motionState = e.target.value; });
  $('backdrop-select').addEventListener('change', (e) => { state.backdrop = e.target.value; });

  $('body-angle').addEventListener('input', (e) => {
    state.bodyAngle = Number(e.target.value);
    $('body-angle-val').textContent = `${state.bodyAngle}°`;
  });
  $('cannon-angle').addEventListener('input', (e) => {
    state.cannonAngle = Number(e.target.value);
    $('cannon-angle-val').textContent = `${state.cannonAngle}°`;
  });
  $('zoom-slider').addEventListener('input', (e) => {
    state.zoom = Number(e.target.value) / 100;
    $('zoom-val').textContent = `${state.zoom.toFixed(2)}x`;
  });
  $('chk-auto-rotate').addEventListener('change', (e) => { state.autoRotate = e.target.checked; });
  $('chk-mouse-aim').addEventListener('change', (e) => { state.mouseAim = e.target.checked; });
  $('chk-pivot').addEventListener('change', (e) => { state.showPivot = e.target.checked; });
  $('chk-collision').addEventListener('change', (e) => { state.showCollision = e.target.checked; });
  $('chk-bbox').addEventListener('change', (e) => { state.showBbox = e.target.checked; });
  $('btn-reset-view').addEventListener('click', () => {
    state.bodyAngle = 0;
    state.cannonAngle = 0;
    state.zoom = 1.25;
    state.autoRotate = false;
    $('body-angle').value = '0';
    $('cannon-angle').value = '0';
    $('zoom-slider').value = '125';
    $('chk-auto-rotate').checked = false;
    $('body-angle-val').textContent = '0°';
    $('cannon-angle-val').textContent = '0°';
    $('zoom-val').textContent = '1.25x';
  });

  // Effects controls
  $('effect-select').addEventListener('change', (e) => selectEffectIndex(Number(e.target.value)));
  $('effect-speed').addEventListener('change', (e) => { state.fxSpeed = Number(e.target.value) || 1; });
  $('btn-fx-play').addEventListener('click', () => {
    state.fxPlaying = !state.fxPlaying;
    state.fxLastStepAt = performance.now();
    $('btn-fx-play').textContent = state.fxPlaying ? 'Pause' : 'Play';
  });
  $('btn-fx-restart').addEventListener('click', () => {
    state.fxFrame = 0;
    state.fxPlaying = true;
    state.fxLastStepAt = performance.now();
    $('btn-fx-play').textContent = 'Pause';
    updateFxReadout();
  });
  $('btn-fx-prev').addEventListener('click', () => {
    const total = effectTotalFrames(state.effectItems[state.effectIndex]);
    if (total > 0) {
      state.fxPlaying = false;
      $('btn-fx-play').textContent = 'Play';
      state.fxFrame = (state.fxFrame - 1 + total) % total;
      updateFxReadout();
    }
  });
  $('btn-fx-next').addEventListener('click', () => {
    const total = effectTotalFrames(state.effectItems[state.effectIndex]);
    if (total > 0) {
      state.fxPlaying = false;
      $('btn-fx-play').textContent = 'Play';
      state.fxFrame = (state.fxFrame + 1) % total;
      updateFxReadout();
    }
  });
  $('chk-fx-loop').addEventListener('change', (e) => { state.fxLoop = e.target.checked; });

  // Practice controls
  $('btn-practice-start').addEventListener('click', () => state.detail && practice.start(state.detail, state.externalId));
  $('btn-spawn-enemy').addEventListener('click', () => practice.spawnDummy('enemy'));
  $('btn-spawn-ally').addEventListener('click', () => practice.spawnDummy('ally'));
  $('btn-clear-dummies').addEventListener('click', () => practice.clearDummies());
  $('btn-practice-pause').addEventListener('click', () => {
    practice.paused = !practice.paused;
    $('btn-practice-pause').textContent = practice.paused ? 'Resume' : 'Pause';
  });
  $('chk-ov-range').addEventListener('change', (e) => { practice.overlays.skillRange = e.target.checked; });
  $('chk-ov-aoe').addEventListener('change', (e) => { practice.overlays.aoe = e.target.checked; });
  $('chk-ov-proj').addEventListener('change', (e) => { practice.overlays.projectilePaths = e.target.checked; });
  $('chk-ov-hitbox').addEventListener('change', (e) => { practice.overlays.hitboxes = e.target.checked; });

  // Canvas interactions
  const canvas = $('studio-canvas');
  canvas.addEventListener('mousedown', (e) => {
    if (state.mode === 'practice') {
      const rect = canvas.getBoundingClientRect();
      practice.aimWorld = practice.screenToWorld(e.clientX - rect.left, e.clientY - rect.top, canvas.width, canvas.height);
      practice.fireBasic();
      return;
    }
    state.draggingCanvas = true;
  });
  window.addEventListener('mouseup', () => { state.draggingCanvas = false; });
  canvas.addEventListener('mousemove', (e) => {
    const rect = canvas.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    if (state.mode === 'practice') {
      practice.aimWorld = practice.screenToWorld(x, y, canvas.width, canvas.height);
      return;
    }
    if (state.mode === 'sprite' && (state.mouseAim || state.draggingCanvas)) {
      const deg = ((Math.atan2(x - canvas.width / 2, -(y - canvas.height / 2)) * 180) / Math.PI + 360) % 360;
      const rounded = Math.round(deg) % 360;
      state.cannonAngle = rounded;
      $('cannon-angle').value = String(rounded);
      $('cannon-angle-val').textContent = `${rounded}°`;
      if (state.draggingCanvas) {
        state.bodyAngle = rounded;
        $('body-angle').value = String(rounded);
        $('body-angle-val').textContent = `${rounded}°`;
      }
    }
  });
}

async function loadRoster() {
  try {
    const roster = await fetchJson('/api/dev/tank-studio/tanks');
    state.roster = roster;
    const c = roster.counts || {};
    $('studio-summary').textContent = `${c.active || 0} active · ${c.retired || 0} retired · ${c.custom || 0} custom · mode=${roster.organizedMode}`;
    applyBrowserFilters();
    if (!state.selectedSlug) {
      const initial = roster.tanks.find((t) => t.slug === 'songoku') || roster.tanks[0];
      if (initial) await selectTank(initial.slug);
    }
  } catch (err) {
    showOverlayMsg(`Failed to load tank roster: ${err.message}`);
  }
}

wireEvents();
loadRoster();
requestAnimationFrame(renderLoop);
