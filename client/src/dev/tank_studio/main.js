/**
 * Main controller for Bang Bang Developer Tank Studio (/dev/tank-studio/).
 */
import {
  NORMAL_TICK_MS,
  resourceSequence,
  timelineSample,
} from '../../rendering/battle_effects.js';
import {
  NativeEffectClock,
  isNativeEffectMovie,
  nativeEffectSample,
} from '../../rendering/effect_timeline.js';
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
  drawSequence2D,
  drawTankPart,
  effectTotalFrames,
  renderEffectStage,
  renderEffectThumbnail,
  resolveAppearanceParts,
  resolveBuffSequence,
  resolveExhibitSequence,
  resolveProjectileSequence,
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
  inspectorOpen: false,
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
  soundEnabled: true,
  lastFireTriggerAt: null,
  spriteFx: [],
  previewBuffs: new Map(),
  skillBuffCycle: new Map(),
  allEffectItems: [],
  effectItems: [],
  effectCategoryFilter: 'all',
  effectIndex: 0,
  fxGalleryDirty: true,
  fxPlaying: true,
  fxLoop: true,
  fxTankUnder: true,
  fxSpeed: 1,
  fxFrame: 0,
  fxLastStepAt: performance.now(),
  fxLastThumbScanAt: 0,
  fxClock: new NativeEffectClock(),
  draggingCanvas: false,
  dragStartX: 0,
  dragStartY: 0,
};

function keyBadgeForSlot(slotKey) {
  const k = String(slotKey || '').toLowerCase();
  if (k === 'basic') return 'LMB';
  if (k === 'passive') return 'P';
  if (k === 'e') return 'E';
  if (k === 'space') return 'SPC';
  if (k === 'r') return 'R';
  return k.toUpperCase().slice(0, 3) || '?';
}

function skillEmblemForSlot(slotKey) {
  const k = String(slotKey || '').toLowerCase();
  if (k === 'basic') return '◎';
  if (k === 'passive') return '✦';
  return '⚡';
}

function buildSkillEmblemNode(slotKey, title = '') {
  const sp = document.createElement('span');
  sp.className = 'skill-tile-emblem';
  sp.textContent = skillEmblemForSlot(slotKey);
  if (title) sp.title = title;
  return sp;
}

const stageSize = { w: 960, h: 620 };
let studioCanvasEl = null;
let studioCtx2D = null;
let fxThumbObserver = null;

function getStudioCtx() {
  if (!studioCanvasEl) {
    studioCanvasEl = $('studio-canvas');
    if (studioCanvasEl) {
      studioCtx2D = studioCanvasEl.getContext('2d', { alpha: false }) || studioCanvasEl.getContext('2d');
    }
  }
  return studioCtx2D;
}

const hudCache = {
  vitalsMode: '',
  hpFill: null,
  hpText: null,
  hpPct: -1,
  hpLabel: '',
  mpFill: null,
  mpText: null,
  mpPct: -1,
  mpLabel: '',
  prepEl: null,
  buffsSig: '',
  hotbarSig: '',
  hotbarNodes: new Map(),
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
  $('browser-count').textContent = `${state.filtered.length}/${all.length}`;
  renderTankList();
}

function renderTankList() {
  const listEl = $('tank-list');
  const frag = document.createDocumentFragment();
  for (const tank of state.filtered) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `tank-item${tank.slug === state.selectedSlug ? ' active' : ''}`;
    btn.dataset.slug = tank.slug;
    btn.dataset.tankId = String(tank.tankId);
    const tag = tank.retired ? 'retired' : tank.origin === 'original' ? tank.status : 'active';
    btn.title = `${tank.name} (#${tank.tankId} · ${tank.role} · ${tag})`;

    const box = document.createElement('div');
    box.className = 'tank-thumb-box';
    if (tank.portraitUrl) {
      const img = document.createElement('img');
      img.className = 'tank-thumb';
      img.alt = tank.name;
      img.loading = 'lazy';
      img.decoding = 'async';
      img.src = tank.portraitUrl;
      img.addEventListener('error', () => {
        const fb = document.createElement('span');
        fb.className = 'tank-thumb-fallback';
        fb.textContent = (tank.name || tank.slug || '?').slice(0, 3).toUpperCase();
        box.replaceChildren(fb);
      }, { once: true });
      box.appendChild(img);
    } else {
      const fb = document.createElement('span');
      fb.className = 'tank-thumb-fallback';
      fb.textContent = (tank.name || tank.slug || '?').slice(0, 3).toUpperCase();
      box.appendChild(fb);
    }

    const dot = document.createElement('span');
    dot.className = `val-dot ${tank.validationStatus}`;
    dot.title = tank.validationStatus;

    const label = document.createElement('span');
    label.className = 'tank-tile-label';
    label.textContent = tank.name;

    btn.append(box, dot, label);
    btn.addEventListener('click', () => selectTank(tank.slug));
    frag.appendChild(btn);
  }
  listEl.replaceChildren(frag);
}

function updateActiveTankTile(slug) {
  for (const btn of $('tank-list').querySelectorAll('.tank-item')) {
    btn.classList.toggle('active', btn.dataset.slug === slug);
  }
}

function renderAppearancePills(detail) {
  const wrap = $('appearance-pills');
  const sel = $('appearance-select');
  wrap.replaceChildren();
  sel.replaceChildren();
  const options = detail?.appearances?.options || [];
  options.forEach((opt, idx) => {
    const o = document.createElement('option');
    o.value = String(opt.externalId);
    o.textContent = opt.label;
    sel.appendChild(o);

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `seg-btn${Number(opt.externalId) === Number(state.externalId) ? ' active' : ''}`;
    btn.dataset.extId = String(opt.externalId);
    btn.title = opt.label;
    btn.textContent = idx === 0 ? 'Default' : `Skin ${idx}`;
    btn.addEventListener('click', () => setAppearance(Number(opt.externalId)));
    wrap.appendChild(btn);
  });
}

async function setAppearance(extId) {
  if (!extId) return;
  state.externalId = extId;
  $('appearance-select').value = String(extId);
  for (const b of $('appearance-pills').querySelectorAll('.seg-btn')) {
    b.classList.toggle('active', Number(b.dataset.extId) === Number(extId));
  }
  await host.preloadTankAppearance(state.externalId, state.detail);
  rebuildEffectList();
}

function extractBuffTogglesForDetail(detail) {
  const buffs = [];
  const seen = new Set();
  for (const asset of detail?.assets || []) {
    const m = /^buff:(\d+):szBuffSwf$/i.exec(String(asset.runtimeTarget || ''));
    if (!m) continue;
    const buffId = Number(m[1]);
    if (seen.has(buffId)) continue;
    seen.add(buffId);
    const shortName = asset.displayName || asset.filename.replace(/\.\w+$/, '');
    buffs.push({
      buffId,
      label: shortName,
      semanticKey: asset.semanticKey || '',
      asset,
    });
  }
  return buffs;
}

function togglePreviewBuff(buffId, label = `Buff ${buffId}`, forceOn = false) {
  if (!buffId) return;
  if (!forceOn && state.previewBuffs.has(buffId)) {
    state.previewBuffs.delete(buffId);
    renderSpriteSkillBar();
    return;
  }
  const catalog = host.catalog;
  const resolved = resolveBuffSequence(host, catalog, buffId);
  if (resolved?.sequence?.frames?.length) {
    state.previewBuffs.set(buffId, {
      buffId,
      label,
      sequence: resolved.sequence,
      row: resolved.row || null,
      startedAt: performance.now(),
    });
    if (state.soundEnabled && resolved.row?.resources?.szBuffMp3) {
      host.playSound(resolved.row.resources.szBuffMp3, 0.5);
    }
  }
  renderSpriteSkillBar();
}

async function triggerSpriteSkillPreview(skill) {
  if (!skill) return;
  const catalog = await host.ensureCatalog().catch(() => null);
  const now = performance.now();
  state.lastFireTriggerAt = now;

  const rad = (state.cannonAngle * Math.PI) / 180;
  const dx = Math.sin(rad);
  const dy = -Math.cos(rad);
  const impactDist = 175;

  const srow = catalog?.skills?.[String(skill.skillId)];
  let spawnedVisual = false;

  if (catalog && srow) {
    const castExhibits = [srow.iChargeEffectId, srow.iSkillEffectId, srow.iSkillEffectId2].filter(Boolean);
    for (const eid of castExhibits) {
      const castFx = resolveExhibitSequence(host, catalog, eid, 'szFireEffectSwf', 'movie');
      if (castFx?.sequence?.frames?.length) {
        spawnedVisual = true;
        state.spriteFx.push({
          kind: 'cast',
          sequence: castFx.sequence,
          startedAt: now,
          startNormalTick: null,
          nativeTimeline: isNativeEffectMovie(castFx.sequence),
          layer: castFx.lifecycle?.layer || 'above-actors',
          rotation: castFx.lifecycle?.needDirection ? rad : 0,
          autoCenter: false,
          xOff: 0,
          yOff: 0,
        });
      }
      const blowFx = resolveExhibitSequence(host, catalog, eid, 'szExplodeFileName', 'explode');
      if (blowFx?.sequence?.frames?.length && !srow.iBulletEffectId) {
        spawnedVisual = true;
        state.spriteFx.push({
          kind: 'impact',
          sequence: blowFx.sequence,
          startedAt: now + 120,
          startNormalTick: null,
          nativeTimeline: isNativeEffectMovie(blowFx.sequence),
          layer: 'above-actors',
          rotation: blowFx.lifecycle?.rotateBlow ? rad : 0,
          autoCenter: false,
          xOff: dx * 120,
          yOff: dy * 120,
        });
      }
      if (state.soundEnabled && castFx?.exhibit?.resources?.szFireSound) {
        host.playSound(castFx.exhibit.resources.szFireSound, 0.55);
      } else if (state.soundEnabled) {
        const rawEx = catalog.exhibits?.[String(eid)];
        if (rawEx?.resources?.szFireSound) host.playSound(rawEx.resources.szFireSound, 0.55);
      }
    }

    const bulletResolved = resolveProjectileSequence(host, catalog, skill.skillId, state.externalId);
    if (bulletResolved?.sequence?.frames?.length) {
      spawnedVisual = true;
      const ex = bulletResolved.exhibit;
      const lc = bulletResolved.lifecycle;
      if (ex?.resources?.szFireEffectSwf) {
        const muzzleSeq = resourceSequence(host.assets, ex.resources.szFireEffectSwf, { kind: 'movie', exhibit: ex });
        if (muzzleSeq?.frames?.length) {
          state.spriteFx.push({
            kind: 'cast',
            sequence: muzzleSeq,
            startedAt: now,
            startNormalTick: null,
            nativeTimeline: isNativeEffectMovie(muzzleSeq),
            layer: lc.layer || 'above-actors',
            rotation: lc.needDirection ? rad : 0,
            autoCenter: false,
            xOff: 0,
            yOff: 0,
          });
        }
      }
      if (state.soundEnabled && ex?.resources?.szFireSound) {
        host.playSound(ex.resources.szFireSound, 0.5);
      }
      const impactSeq = ex?.resources?.szExplodeFileName
        ? resourceSequence(host.assets, ex.resources.szExplodeFileName, { kind: 'explode', exhibit: ex })
        : null;
      if (ex?.resources?.szExplodeFileName) host.ensureResourceLoaded(ex.resources.szExplodeFileName);
      state.spriteFx.push({
        kind: 'projectile',
        sequence: bulletResolved.sequence,
        exhibit: ex,
        startedAt: now,
        durationMs: 420,
        layer: lc.layer || 'above-actors',
        rotation: rad,
        autoCenter: false,
        startXOff: dx * 22,
        startYOff: dy * 22,
        endXOff: dx * impactDist,
        endYOff: dy * impactDist,
        impactSeq,
        impactRotation: lc.rotateBlow ? rad : 0,
        impactSound: ex?.resources?.szExplodeSound || null,
      });
    }
  }

  const slotNameKey = skill.slotKey || skill.slot || '';
  const slotPrefix = `skills.${slotNameKey}`;
  const matchingBuffs = extractBuffTogglesForDetail(state.detail).filter(
    (b) => b.semanticKey.startsWith(slotPrefix) || b.semanticKey.includes(`.${slotNameKey}_`),
  );
  if (matchingBuffs.length > 0) {
    spawnedVisual = true;
    const prevIdx = state.skillBuffCycle.get(skill.skillId) ?? -1;
    const nextIdx = (prevIdx + 1) % matchingBuffs.length;
    for (const mb of matchingBuffs) state.previewBuffs.delete(mb.buffId);
    state.skillBuffCycle.set(skill.skillId, nextIdx);
    const chosen = matchingBuffs[nextIdx];
    togglePreviewBuff(chosen.buffId, chosen.label, true);
  }

  if (!spawnedVisual) {
    const slotItem = state.allEffectItems.find(
      (i) => i.supported && i.kind === 'sequence' && (
        i.skillId === skill.skillId ||
        String(i.asset?.semanticKey || '').startsWith(slotPrefix)
      ),
    );
    if (slotItem?.sequence?.frames?.length) {
      state.spriteFx.push({
        kind: 'cast',
        sequence: slotItem.sequence,
        startedAt: now,
        startNormalTick: null,
        nativeTimeline: isNativeEffectMovie(slotItem.sequence),
        layer: 'above-actors',
        rotation: 0,
        autoCenter: slotItem.autoCenter !== false,
        xOff: 0,
        yOff: 0,
      });
    }
  }
}

function renderSpriteSkillBar() {
  const bar = $('sprite-skill-bar');
  if (!bar) return;
  bar.replaceChildren();
  const detail = state.detail;
  if (!detail) return;

  for (const sk of detail.skills || []) {
    const slotKey = String(sk.slotKey || sk.slot || '');
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'skill-tile';
    btn.dataset.skillId = String(sk.skillId);
    btn.dataset.slotKey = slotKey;
    btn.title = `${sk.name} (ID ${sk.skillId})${sk.description ? ` — ${sk.description}` : ''} · Click để xem VFX`;
    if (sk.iconUrl) {
      const icon = document.createElement('img');
      icon.src = sk.iconUrl;
      icon.alt = sk.name;
      icon.addEventListener('error', () => {
        icon.replaceWith(buildSkillEmblemNode(slotKey, sk.name));
      }, { once: true });
      btn.appendChild(icon);
    } else {
      btn.appendChild(buildSkillEmblemNode(slotKey, sk.name));
    }
    const keycap = document.createElement('span');
    keycap.className = 'skill-keycap';
    keycap.textContent = keyBadgeForSlot(slotKey);
    btn.appendChild(keycap);
    btn.addEventListener('click', () => triggerSpriteSkillPreview(sk));
    bar.appendChild(btn);
  }

  const buffToggles = extractBuffTogglesForDetail(detail);
  if (buffToggles.length > 0) {
    const auraWrap = document.createElement('div');
    auraWrap.className = 'aura-pill-row';
    for (const b of buffToggles) {
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = `buff-toggle-btn${state.previewBuffs.has(b.buffId) ? ' active' : ''}`;
      chip.textContent = b.label;
      chip.title = `Toggle buff #${b.buffId}`;
      chip.addEventListener('click', () => togglePreviewBuff(b.buffId, b.label));
      auraWrap.appendChild(chip);
    }
    bar.appendChild(auraWrap);
  }

  if (state.previewBuffs.size > 0 || state.spriteFx.length > 0) {
    const clr = document.createElement('button');
    clr.type = 'button';
    clr.className = 'btn-mini';
    clr.textContent = '✕';
    clr.title = 'Clear active buffs & VFX';
    clr.addEventListener('click', () => {
      state.previewBuffs.clear();
      state.spriteFx = [];
      state.skillBuffCycle.clear();
      renderSpriteSkillBar();
    });
    bar.appendChild(clr);
  }
}

async function selectTank(slug) {
  if (!slug) return;
  state.selectedSlug = slug;
  state.spriteFx = [];
  state.previewBuffs.clear();
  state.skillBuffCycle.clear();
  updateActiveTankTile(slug);
  showOverlayMsg('');
  try {
    const [detail] = await Promise.all([
      fetchJson(`/api/dev/tank-studio/tanks/${encodeURIComponent(slug)}`),
      host.ensureCatalog().then(() => {
        $('studio-catalog-status').textContent = '● ready';
      }).catch(() => {
        $('studio-catalog-status').textContent = '● fallback';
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
    chip.textContent = t.retired ? 'Retired' : t.origin === 'original' ? 'Custom' : 'Active';
    $('selected-meta').textContent = `#${t.tankId} · ${t.role} · ${t.school}`;

    state.externalId = detail.appearances?.default || null;
    renderAppearancePills(detail);
    if (state.externalId) $('appearance-select').value = String(state.externalId);

    await host.preloadTankAppearance(state.externalId, detail);
    renderSpriteSkillBar();
    rebuildEffectList();
    renderActiveInspector();

    if (state.mode === 'practice') {
      await practice.start(detail, state.externalId);
    }
  } catch (err) {
    showOverlayMsg(err.message);
  }
}

function renderFxGalleryStrip() {
  const strip = $('fx-gallery-strip');
  if (!strip) return;
  if (fxThumbObserver) {
    fxThumbObserver.disconnect();
    fxThumbObserver = null;
  }
  strip.replaceChildren();
  const frag = document.createDocumentFragment();
  const deferredCards = [];

  state.effectItems.forEach((item, idx) => {
    const card = document.createElement('button');
    card.type = 'button';
    card.className = `fx-thumb-card${idx === state.effectIndex ? ' active' : ''}`;
    card.dataset.fxIndex = String(idx);
    card.title = item.label + (item.note ? ` — ${item.note}` : '');

    const cvs = document.createElement('canvas');
    cvs.className = 'fx-thumb-canvas';
    cvs.width = 56;
    cvs.height = 56;
    const eager = idx < 12;
    const drawn = renderEffectThumbnail(cvs, host, item, { allowFetch: eager });
    cvs.dataset.drawn = drawn ? '1' : '0';
    cvs.dataset.eager = eager ? '1' : '0';

    const frames = effectTotalFrames(item);
    if (frames > 0) {
      const badge = document.createElement('span');
      badge.className = 'fx-frame-badge';
      badge.textContent = `${frames}f`;
      card.appendChild(badge);
    }

    const title = document.createElement('span');
    title.className = 'fx-thumb-title';
    title.textContent = item.label.replace(/^\[[^\]]+\]\s*/, '');

    card.append(cvs, title);
    card.addEventListener('click', () => selectEffectIndex(idx));
    frag.appendChild(card);
    if (!eager && !drawn) deferredCards.push({ card, cvs, idx });
  });
  strip.appendChild(frag);

  if (deferredCards.length > 0 && typeof IntersectionObserver !== 'undefined') {
    fxThumbObserver = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          const card = entry.target;
          const cvs = card.querySelector('canvas.fx-thumb-canvas');
          const idx = Number(card.dataset.fxIndex);
          const item = state.effectItems[idx];
          fxThumbObserver?.unobserve(card);
          if (cvs && item) {
            cvs.dataset.eager = '1';
            if (renderEffectThumbnail(cvs, host, item, { allowFetch: true })) {
              cvs.dataset.drawn = '1';
            }
          }
        }
      },
      { root: strip, rootMargin: '120px' },
    );
    for (const d of deferredCards) fxThumbObserver.observe(d.card);
  }
}

function rebuildEffectList(selectSemanticKey = null) {
  if (!state.detail) return;
  state.allEffectItems = buildTankEffectItems(state.detail, host.catalog, state.externalId, host);
  const catFilter = state.effectCategoryFilter || 'all';
  state.effectItems = catFilter === 'all'
    ? state.allEffectItems
    : state.allEffectItems.filter((item) => item.filterGroup === catFilter);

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
  state.effectIndex = Math.max(0, Math.min(Math.max(0, state.effectItems.length - 1), targetIdx));
  if (state.mode === 'effects') {
    state.fxGalleryDirty = false;
    renderFxGalleryStrip();
    selectEffectIndex(state.effectIndex);
  } else {
    state.fxGalleryDirty = true;
  }
}

function selectEffectIndex(idx) {
  if (!state.effectItems.length) {
    state.effectIndex = 0;
    $('fx-audio-player').classList.add('hidden');
    $('fx-status-note').textContent = 'Empty category';
    updateFxReadout();
    return;
  }
  state.effectIndex = Math.max(0, Math.min(state.effectItems.length - 1, idx));
  $('effect-select').value = String(state.effectIndex);
  for (const card of $('fx-gallery-strip').querySelectorAll('.fx-thumb-card')) {
    card.classList.toggle('active', Number(card.dataset.fxIndex) === state.effectIndex);
  }
  state.fxFrame = 0;
  state.fxLastStepAt = performance.now();
  const item = state.effectItems[state.effectIndex];
  if (item?.sequence?.source || item?.asset) {
    host.ensureResourceLoaded(item.sequence?.source || item.asset);
  }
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
  const cur = total > 0 ? (state.fxFrame % total) + 1 : 0;
  $('fx-frame-readout').textContent = `${cur} / ${total}`;
  const scrubber = $('fx-scrubber');
  scrubber.max = String(Math.max(0, total - 1));
  scrubber.value = String(total > 0 ? state.fxFrame % total : 0);
}

function renderActiveInspector() {
  if (!state.inspectorOpen) return;
  renderInspector($('inspector-body'), state.detail, state.inspTab, {
    onPreviewAsset: (assetItem) => {
      switchMode('effects');
      state.effectCategoryFilter = 'all';
      $('effect-category-filter').value = 'all';
      for (const b of $('fx-category-pills').querySelectorAll('.seg-btn')) {
        b.classList.toggle('active', b.dataset.cat === 'all');
      }
      rebuildEffectList(assetItem.semanticKey);
      if (assetItem.mediaKind === 'audio') {
        const audioEl = $('fx-audio-player');
        audioEl.play?.().catch(() => null);
      }
    },
    onTriggerSkill: (sk) => {
      if (state.mode === 'practice') {
        if (sk.slotKey === 'basic' || sk.slot === 0) practice.fireBasic();
        else practice.castSlot(sk.slot);
      } else {
        if (state.mode !== 'sprite') switchMode('sprite');
        triggerSpriteSkillPreview(sk);
      }
    },
  });
}

function buildVitalBarRef(kindClass) {
  const bar = document.createElement('div');
  bar.className = 'vital-bar';
  const fill = document.createElement('div');
  fill.className = `vital-fill ${kindClass}`;
  const text = document.createElement('span');
  text.className = 'vital-text';
  bar.append(fill, text);
  return { bar, fill, text };
}

function renderPracticeEvents(snap) {
  const evEl = $('practice-events');
  if (!evEl || evEl.classList.contains('hidden')) return;
  evEl.replaceChildren();
  for (const ev of [...(snap?.events || [])].reverse().slice(0, 12)) {
    const line = document.createElement('div');
    line.textContent = `[${ev.timeMs}ms] ${ev.kind}: ${JSON.stringify(ev)}`;
    evEl.appendChild(line);
  }
}

function renderPracticeHud(snap) {
  if (!snap) return;
  const p = snap.player;
  const vitals = $('practice-vitals');
  const vitalsMode = p.hasMpBar ? 'hp-mp' : 'hp';
  if (hudCache.vitalsMode !== vitalsMode) {
    hudCache.vitalsMode = vitalsMode;
    hudCache.hpPct = -1;
    hudCache.hpLabel = '';
    hudCache.mpPct = -1;
    hudCache.mpLabel = '';
    const hpRef = buildVitalBarRef('hp');
    hudCache.hpFill = hpRef.fill;
    hudCache.hpText = hpRef.text;
    const children = [hpRef.bar];
    if (p.hasMpBar) {
      const mpRef = buildVitalBarRef('mp');
      hudCache.mpFill = mpRef.fill;
      hudCache.mpText = mpRef.text;
      children.push(mpRef.bar);
    } else {
      hudCache.mpFill = null;
      hudCache.mpText = null;
    }
    const prep = document.createElement('span');
    prep.className = 'buff-pill hidden';
    hudCache.prepEl = prep;
    children.push(prep);
    vitals.replaceChildren(...children);
  }

  const hpPct = Math.max(0, Math.min(100, Math.round((p.hp / Math.max(1, p.maxHp)) * 100)));
  const hpText = `HP: ${Math.ceil(p.hp)} / ${Math.ceil(p.maxHp)}${p.shield ? ` (+${Math.round(p.shield)})` : ''}`;
  if (hudCache.hpPct !== hpPct && hudCache.hpFill) {
    hudCache.hpPct = hpPct;
    hudCache.hpFill.style.width = `${hpPct}%`;
  }
  if (hudCache.hpLabel !== hpText && hudCache.hpText) {
    hudCache.hpLabel = hpText;
    hudCache.hpText.textContent = hpText;
  }

  if (p.hasMpBar && hudCache.mpFill && hudCache.mpText) {
    const mpPct = Math.max(0, Math.min(100, Math.round((p.mp / Math.max(1, p.maxMp)) * 100)));
    const mpText = `MP: ${p.mp} / ${p.maxMp}`;
    if (hudCache.mpPct !== mpPct) {
      hudCache.mpPct = mpPct;
      hudCache.mpFill.style.width = `${mpPct}%`;
    }
    if (hudCache.mpLabel !== mpText) {
      hudCache.mpLabel = mpText;
      hudCache.mpText.textContent = mpText;
    }
  }

  if (hudCache.prepEl) {
    if (p.castPrep && p.castPrep.remainingMs > 0) {
      hudCache.prepEl.classList.remove('hidden');
      hudCache.prepEl.textContent = `Niệm ${p.castPrep.remainingMs}ms`;
    } else {
      hudCache.prepEl.classList.add('hidden');
    }
  }

  const buffsEl = $('practice-buffs');
  const visBuffs = (p.buffs || []).filter((b) => b.hudVisible !== false).slice(0, 8);
  const buffItems = visBuffs.map((b) => {
    const timer = b.permanent ? '∞' : `${(Math.ceil(b.remainingMs / 100) / 10).toFixed(1)}s`;
    const label = `${b.name || b.desc || `#${b.templateId}`} ${timer}`;
    return { label, tip: b.desc || b.name || '' };
  });
  const buffsSig = buffItems.map((x) => x.label).join('|');
  if (buffsSig !== hudCache.buffsSig) {
    hudCache.buffsSig = buffsSig;
    const frag = document.createDocumentFragment();
    for (const item of buffItems) {
      const pill = document.createElement('span');
      pill.className = 'buff-pill';
      pill.textContent = item.label;
      if (item.tip) pill.title = item.tip;
      frag.appendChild(pill);
    }
    buffsEl.replaceChildren(frag);
  }

  const hotbar = $('practice-hotbar');
  const iconMap = new Map((state.detail?.skills || []).map((s) => [s.skillId, s.iconUrl]));
  const slots = p.slots || [];
  const hotbarSig = slots.map((s) => `${s.slot}:${s.skillId}:${s.iconUrl || iconMap.get(s.skillId) || ''}`).join('|');

  if (hotbarSig !== hudCache.hotbarSig) {
    hudCache.hotbarSig = hotbarSig;
    hudCache.hotbarNodes.clear();
    const frag = document.createDocumentFragment();
    for (const slot of slots) {
      const slotKey = String(slot.slotKey || slot.slot || '');
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'skill-slot-btn';
      btn.dataset.slot = String(slot.slot);
      btn.title = `[${slotKey.toUpperCase()}] ${slot.name}${slot.range ? ` · Tầm ${slot.range}` : ''}${slot.description ? `\n${slot.description}` : ''}`;

      const iconUrl = slot.iconUrl || iconMap.get(slot.skillId);
      if (iconUrl) {
        const img = document.createElement('img');
        img.src = iconUrl;
        img.alt = slot.name;
        img.addEventListener('error', () => {
          img.replaceWith(buildSkillEmblemNode(slotKey, slot.name));
        }, { once: true });
        btn.appendChild(img);
      } else {
        btn.appendChild(buildSkillEmblemNode(slotKey, slot.name));
      }

      const keycap = document.createElement('span');
      keycap.className = 'skill-keycap';
      keycap.textContent = keyBadgeForSlot(slotKey);
      btn.appendChild(keycap);

      const mask = document.createElement('span');
      mask.className = 'cd-mask hidden';
      btn.appendChild(mask);

      const charges = document.createElement('span');
      charges.className = 'charge-badge hidden';
      btn.appendChild(charges);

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

      hudCache.hotbarNodes.set(slot.slot, { btn, mask, charges, cdText: '', chText: '', onCd: null });
      frag.appendChild(btn);
    }
    hotbar.replaceChildren(frag);
  }

  for (const slot of slots) {
    const ref = hudCache.hotbarNodes.get(slot.slot);
    if (!ref) continue;
    const onCd = Boolean(slot.readyInMs > 0 || slot.sealed);
    if (ref.onCd !== onCd) {
      ref.onCd = onCd;
      ref.btn.classList.toggle('on-cd', onCd);
    }
    const cdText = slot.readyInMs > 0 ? `${(slot.readyInMs / 1000).toFixed(1)}s` : '';
    if (ref.cdText !== cdText) {
      ref.cdText = cdText;
      ref.mask.textContent = cdText;
      ref.mask.classList.toggle('hidden', !cdText);
    }
    const chText = slot.maxCharges ? `${slot.charges}/${slot.maxCharges}` : '';
    if (ref.chText !== chText) {
      ref.chText = chText;
      ref.charges.textContent = chText;
      ref.charges.classList.toggle('hidden', !chText);
    }
  }

  renderPracticeEvents(snap);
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
  $('fx-gallery-wrap').classList.toggle('hidden', nextMode !== 'effects');
  $('controls-practice').classList.toggle('hidden', nextMode !== 'practice');
  $('practice-hud').classList.toggle('hidden', nextMode !== 'practice');
  showOverlayMsg('');

  if (prev === 'practice') {
    practice.detachKeyboard();
    await practice.stop();
  }
  if (nextMode === 'effects' && state.fxGalleryDirty) {
    state.fxGalleryDirty = false;
    renderFxGalleryStrip();
    selectEffectIndex(state.effectIndex);
  }
  if (nextMode === 'practice') {
    practice.attachKeyboard();
    if (state.detail) {
      await practice.start(state.detail, state.externalId);
    }
  }
}

function syncCanvasSize() {
  const canvas = $('studio-canvas');
  const wrap = canvas?.parentElement;
  if (!canvas || !wrap) return stageSize;
  const w = Math.max(320, Math.floor(wrap.clientWidth));
  const h = Math.max(240, Math.floor(wrap.clientHeight));
  stageSize.w = w;
  stageSize.h = h;
  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w;
    canvas.height = h;
  }
  return stageSize;
}

function renderSpriteStageBuffs(ctx, cx, cy, now, bottom) {
  for (const entry of state.previewBuffs.values()) {
    const isBottom = [1, 2].includes(Number(entry.row?.iBuffLayer));
    if (isBottom !== bottom) continue;
    const seq = entry.sequence;
    if (!seq?.frames?.length) continue;
    const sample = timelineSample(seq.frames.length, now - entry.startedAt, seq.frameMs || NORMAL_TICK_MS, true);
    if (!sample) continue;
    drawSequence2D(ctx, host, seq, sample.index, cx, cy, 0, state.zoom, 1, { autoCenter: true });
  }
}

function renderSpriteStageFx(ctx, cx, cy, now, normalTick, layerFilter) {
  const nextList = [];
  const newlySpawned = [];
  for (const fx of state.spriteFx) {
    if (now < fx.startedAt) {
      nextList.push(fx);
      continue;
    }
    if (fx.kind === 'projectile') {
      if (fx.layer !== layerFilter) {
        nextList.push(fx);
        continue;
      }
      const prog = Math.min(1, (now - fx.startedAt) / Math.max(1, fx.durationMs));
      const x = cx + (fx.startXOff + (fx.endXOff - fx.startXOff) * prog) * state.zoom;
      const y = cy + (fx.startYOff + (fx.endYOff - fx.startYOff) * prog) * state.zoom;
      const sample = timelineSample(fx.sequence.frames.length, now - fx.startedAt, fx.sequence.frameMs || NORMAL_TICK_MS, true);
      if (sample) {
        drawSequence2D(ctx, host, fx.sequence, sample.index, x, y, fx.rotation, state.zoom, 1, { autoCenter: false });
      }
      if (prog < 1) {
        nextList.push(fx);
      } else {
        if (fx.impactSeq?.frames?.length) {
          newlySpawned.push({
            kind: 'impact',
            sequence: fx.impactSeq,
            startedAt: now,
            startNormalTick: null,
            nativeTimeline: isNativeEffectMovie(fx.impactSeq),
            layer: 'above-actors',
            rotation: fx.impactRotation || 0,
            autoCenter: false,
            xOff: fx.endXOff,
            yOff: fx.endYOff,
          });
        }
        if (state.soundEnabled && fx.impactSound) {
          host.playSound(fx.impactSound, 0.45);
        }
      }
      continue;
    }

    if (fx.layer !== layerFilter) {
      nextList.push(fx);
      continue;
    }
    let sample;
    if (fx.nativeTimeline) {
      if (fx.startNormalTick == null) fx.startNormalTick = normalTick;
      sample = nativeEffectSample(fx.sequence.frames.length, normalTick - fx.startNormalTick, false);
    } else {
      sample = timelineSample(fx.sequence.frames.length, now - fx.startedAt, fx.sequence.frameMs || NORMAL_TICK_MS, false);
    }
    if (!sample || (fx.nativeTimeline && sample.complete)) continue;
    drawSequence2D(
      ctx,
      host,
      fx.sequence,
      sample.index,
      cx + (fx.xOff || 0) * state.zoom,
      cy + (fx.yOff || 0) * state.zoom,
      fx.rotation || 0,
      state.zoom,
      1,
      { autoCenter: Boolean(fx.autoCenter) },
    );
    if (!sample.complete) nextList.push(fx);
  }
  state.spriteFx = [...nextList, ...newlySpawned];
}

function refreshPendingGalleryThumbs() {
  const strip = $('fx-gallery-strip');
  if (!strip) return;
  const pending = strip.querySelectorAll('canvas.fx-thumb-canvas[data-drawn="0"][data-eager="1"]');
  for (const cvs of pending) {
    const idx = Number(cvs.closest('.fx-thumb-card')?.dataset.fxIndex);
    const item = state.effectItems[idx];
    if (!item) continue;
    if (renderEffectThumbnail(cvs, host, item, { allowFetch: false })) {
      cvs.dataset.drawn = '1';
    }
  }
}

function renderLoop(now) {
  if (document.hidden) {
    requestAnimationFrame(renderLoop);
    return;
  }
  const ctx = getStudioCtx();
  if (!ctx) {
    requestAnimationFrame(renderLoop);
    return;
  }
  host.beginFrame();
  const { w, h } = stageSize;
  const normalTick = state.fxClock.sample(now);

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
      || resolveAppearanceParts(host.catalog, state.detail, state.externalId, host);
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
    renderSpriteStageBuffs(ctx, cx, cy, now, true);
    renderSpriteStageFx(ctx, cx, cy, now, normalTick, 'below-actors');

    let box = { w: 0, h: 0 };
    if (state.partFilter !== 'cannon' && parts.body) {
      const r = drawTankPart(ctx, host, parts.body, cx, cy, state.bodyAngle, now, { moving, zoom });
      box = { w: Math.max(box.w, r.w), h: Math.max(box.h, r.h) };
    }
    if (state.partFilter !== 'body' && parts.cannon) {
      const r = drawTankPart(ctx, host, parts.cannon, cx, cy, state.cannonAngle, now, { fireAgeMs: fireAge, zoom });
      box = { w: Math.max(box.w, r.w), h: Math.max(box.h, r.h) };
    }

    renderSpriteStageBuffs(ctx, cx, cy, now, false);
    renderSpriteStageFx(ctx, cx, cy, now, normalTick, 'above-actors');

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
          $('btn-fx-play').textContent = '▶';
        } else {
          state.fxFrame = next % total;
        }
        updateFxReadout();
      }
    }
    if (now - state.fxLastThumbScanAt > 200) {
      state.fxLastThumbScanAt = now;
      refreshPendingGalleryThumbs();
    }
    const tankParts = state.fxTankUnder ? resolveAppearanceParts(host.catalog, state.detail, state.externalId, host) : null;
    renderEffectStage(ctx, host, w, h, item, state.fxFrame, {
      backdrop: state.backdrop,
      zoom: state.zoom,
      showPivot: state.showPivot,
      showBbox: state.showBbox,
      showTankUnder: state.fxTankUnder,
      tankParts,
      bodyAngle: state.bodyAngle,
      cannonAngle: state.cannonAngle,
      nowMs: now,
    });
  } else if (state.mode === 'practice') {
    practice.render(ctx, w, h);
  }

  requestAnimationFrame(renderLoop);
}

function setMotionState(next) {
  state.motionState = next;
  $('motion-state').value = next;
  for (const b of $('motion-pills').querySelectorAll('.seg-btn')) {
    b.classList.toggle('active', b.dataset.motion === next);
  }
}

function setPartFilter(next) {
  state.partFilter = next;
  $('part-filter').value = next;
  for (const b of $('part-pills').querySelectorAll('.seg-btn')) {
    b.classList.toggle('active', b.dataset.part === next);
  }
}

function setBackdrop(next) {
  state.backdrop = next;
  $('backdrop-select').value = next;
  for (const b of $('backdrop-swatches').querySelectorAll('.swatch-btn')) {
    b.classList.toggle('active', b.dataset.backdrop === next);
  }
}

function wireEvents() {
  $('tank-search').addEventListener('input', applyBrowserFilters);
  $('role-filter').addEventListener('change', applyBrowserFilters);
  $('status-filter').addEventListener('change', applyBrowserFilters);
  $('btn-refresh-roster').addEventListener('click', loadRoster);

  $('btn-sound-toggle').addEventListener('click', () => {
    state.soundEnabled = !state.soundEnabled;
    practice.soundEnabled = state.soundEnabled;
    const btn = $('btn-sound-toggle');
    btn.classList.toggle('active', state.soundEnabled);
    btn.setAttribute('aria-pressed', String(state.soundEnabled));
    btn.textContent = state.soundEnabled ? '🔊 SFX' : '🔇 Muted';
  });

  $('btn-toggle-inspector').addEventListener('click', () => {
    state.inspectorOpen = !state.inspectorOpen;
    $('studio-grid').classList.toggle('inspector-open', state.inspectorOpen);
    $('panel-inspector').classList.toggle('collapsed', !state.inspectorOpen);
    const btn = $('btn-toggle-inspector');
    btn.classList.toggle('active', state.inspectorOpen);
    btn.setAttribute('aria-expanded', String(state.inspectorOpen));
    if (state.inspectorOpen) renderActiveInspector();
  });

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

  $('appearance-select').addEventListener('change', (e) => setAppearance(Number(e.target.value)));
  $('part-filter').addEventListener('change', (e) => setPartFilter(e.target.value));
  $('motion-state').addEventListener('change', (e) => setMotionState(e.target.value));
  $('backdrop-select').addEventListener('change', (e) => setBackdrop(e.target.value));

  for (const b of $('motion-pills').querySelectorAll('.seg-btn')) {
    b.addEventListener('click', () => setMotionState(b.dataset.motion));
  }
  for (const b of $('part-pills').querySelectorAll('.seg-btn')) {
    b.addEventListener('click', () => setPartFilter(b.dataset.part));
  }
  for (const b of $('backdrop-swatches').querySelectorAll('.swatch-btn')) {
    b.addEventListener('click', () => setBackdrop(b.dataset.backdrop));
  }

  $('btn-tune-toggle').addEventListener('click', () => {
    $('sprite-tune-popover').classList.toggle('hidden');
  });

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

  // VFX Controls
  for (const b of $('fx-category-pills').querySelectorAll('.seg-btn')) {
    b.addEventListener('click', () => {
      state.effectCategoryFilter = b.dataset.cat || 'all';
      $('effect-category-filter').value = state.effectCategoryFilter;
      for (const other of $('fx-category-pills').querySelectorAll('.seg-btn')) {
        other.classList.toggle('active', other === b);
      }
      rebuildEffectList();
    });
  }
  $('effect-category-filter').addEventListener('change', (e) => {
    state.effectCategoryFilter = e.target.value || 'all';
    for (const b of $('fx-category-pills').querySelectorAll('.seg-btn')) {
      b.classList.toggle('active', b.dataset.cat === state.effectCategoryFilter);
    }
    rebuildEffectList();
  });
  $('effect-select').addEventListener('change', (e) => selectEffectIndex(Number(e.target.value)));
  $('effect-speed').addEventListener('change', (e) => { state.fxSpeed = Number(e.target.value) || 1; });
  $('chk-fx-tank-under').addEventListener('change', (e) => { state.fxTankUnder = e.target.checked; });
  $('btn-fx-play').addEventListener('click', () => {
    state.fxPlaying = !state.fxPlaying;
    state.fxLastStepAt = performance.now();
    $('btn-fx-play').textContent = state.fxPlaying ? '⏸' : '▶';
  });
  $('btn-fx-restart').addEventListener('click', () => {
    state.fxFrame = 0;
    state.fxPlaying = true;
    state.fxLastStepAt = performance.now();
    $('btn-fx-play').textContent = '⏸';
    updateFxReadout();
  });
  $('btn-fx-prev').addEventListener('click', () => {
    const total = effectTotalFrames(state.effectItems[state.effectIndex]);
    if (total > 0) {
      state.fxPlaying = false;
      $('btn-fx-play').textContent = '▶';
      state.fxFrame = (state.fxFrame - 1 + total) % total;
      updateFxReadout();
    }
  });
  $('btn-fx-next').addEventListener('click', () => {
    const total = effectTotalFrames(state.effectItems[state.effectIndex]);
    if (total > 0) {
      state.fxPlaying = false;
      $('btn-fx-play').textContent = '▶';
      state.fxFrame = (state.fxFrame + 1) % total;
      updateFxReadout();
    }
  });
  $('fx-scrubber').addEventListener('input', (e) => {
    const total = effectTotalFrames(state.effectItems[state.effectIndex]);
    if (total > 0) {
      state.fxPlaying = false;
      $('btn-fx-play').textContent = '▶';
      state.fxFrame = Math.max(0, Math.min(total - 1, Number(e.target.value) || 0));
      updateFxReadout();
    }
  });
  $('chk-fx-loop').addEventListener('change', (e) => { state.fxLoop = e.target.checked; });

  // Practice Controls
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
  $('btn-toggle-events').addEventListener('click', () => {
    const ev = $('practice-events');
    const open = ev.classList.contains('hidden');
    ev.classList.toggle('hidden', !open);
    $('btn-toggle-events').setAttribute('aria-expanded', String(open));
    $('btn-toggle-events').classList.toggle('active', open);
    if (open && practice.snapshot) renderPracticeEvents(practice.snapshot);
  });

  // Sprite preview hotkeys (E / Space / R)
  window.addEventListener('keydown', (e) => {
    if (state.mode !== 'sprite' || !state.detail) return;
    const tag = (document.activeElement?.tagName || '').toLowerCase();
    if (tag === 'input' || tag === 'select' || tag === 'textarea') return;
    const key = e.key.toLowerCase();
    let slotKey = null;
    if (key === 'e') slotKey = 'e';
    else if (e.code === 'Space') slotKey = 'space';
    else if (key === 'r') slotKey = 'r';
    if (!slotKey) return;
    const match = (state.detail.skills || []).find((s) => String(s.slotKey || s.slot || '').toLowerCase() === slotKey);
    if (match) {
      e.preventDefault();
      triggerSpriteSkillPreview(match);
    }
  });

  // Canvas interactions + wheel zoom + ResizeObserver
  const canvas = $('studio-canvas');
  syncCanvasSize();
  if (typeof ResizeObserver !== 'undefined' && canvas.parentElement) {
    new ResizeObserver(() => syncCanvasSize()).observe(canvas.parentElement);
  }
  window.addEventListener('resize', syncCanvasSize);
  canvas.addEventListener('wheel', (e) => {
    e.preventDefault();
    const step = e.deltaY < 0 ? 0.1 : -0.1;
    if (state.mode === 'practice') {
      practice.zoom = Math.max(0.55, Math.min(1.4, Number((practice.zoom + step * 0.6).toFixed(2))));
    } else {
      state.zoom = Math.max(0.5, Math.min(4.0, Number((state.zoom + step).toFixed(2))));
      $('zoom-slider').value = String(Math.round(state.zoom * 100));
      $('zoom-val').textContent = `${state.zoom.toFixed(2)}x`;
    }
  }, { passive: false });

  canvas.addEventListener('mousedown', (e) => {
    const rect = canvas.getBoundingClientRect();
    if (state.mode === 'practice') {
      practice.aimWorld = practice.screenToWorld(e.clientX - rect.left, e.clientY - rect.top, canvas.width, canvas.height);
      practice.fireBasic();
      return;
    }
    state.draggingCanvas = true;
    state.dragStartX = e.clientX;
    state.dragStartY = e.clientY;
  });
  window.addEventListener('mouseup', (e) => {
    if (!state.draggingCanvas) return;
    state.draggingCanvas = false;
    if (state.mode === 'sprite' && state.detail) {
      const dist = Math.hypot(e.clientX - state.dragStartX, e.clientY - state.dragStartY);
      if (dist < 5) {
        const basic = (state.detail.skills || []).find((s) => s.slotKey === 'basic' || s.slot === 'basic' || s.slot === 0);
        if (basic) triggerSpriteSkillPreview(basic);
      }
    }
  });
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
    const total = (c.active || 0) + (c.retired || 0) + (c.custom || 0);
    const sumEl = $('studio-summary');
    sumEl.textContent = `${total} tanks`;
    sumEl.title = `${c.active || 0} active · ${c.retired || 0} retired · ${c.custom || 0} custom · mode=${roster.organizedMode}`;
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
