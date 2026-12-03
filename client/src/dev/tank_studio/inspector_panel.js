/**
 * Right-panel Inspector drawer for Tank Studio (Stats, Assets, Diagnostics).
 * Uses safe DOM creation without innerHTML interpolation.
 */

const GROUP_LABELS = [
  ['body_cannon', 'Body & Cannon'],
  ['portraits', 'Portraits'],
  ['appearances', 'Appearances'],
  ['basic_attack', 'Basic Attack'],
  ['passive', 'Passive'],
  ['skills', 'Skills'],
  ['projectiles', 'Projectiles'],
  ['buffs_effects', 'Buffs & VFX'],
  ['audio', 'Audio'],
  ['other', 'Other'],
];

function el(tag, attrs = {}, children = []) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null) continue;
    if (k === 'className') node.className = v;
    else if (k === 'textContent') node.textContent = v;
    else if (k.startsWith('on') && typeof v === 'function') {
      node.addEventListener(k.slice(2).toLowerCase(), v);
    } else {
      node.setAttribute(k, String(v));
    }
  }
  for (const child of Array.isArray(children) ? children : [children]) {
    if (child == null) continue;
    node.appendChild(typeof child === 'string' ? document.createTextNode(child) : child);
  }
  return node;
}

async function copyText(text, btn) {
  const prev = btn.textContent;
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
    }
    btn.textContent = 'Copied';
  } catch {
    btn.textContent = 'Err';
  }
  window.setTimeout(() => {
    btn.textContent = prev;
  }, 1000);
}

export function renderInspector(container, detail, activeTab, {
  onPreviewAsset = () => {},
  onTriggerSkill = () => {},
} = {}) {
  container.replaceChildren();
  if (!detail) {
    container.appendChild(el('p', { className: 'empty-hint', textContent: 'Select a tank.' }));
    return;
  }

  if (activeTab === 'overview') {
    renderOverviewTab(container, detail, onTriggerSkill);
  } else if (activeTab === 'assets') {
    renderAssetsTab(container, detail, onPreviewAsset);
  } else {
    renderDiagnosticsTab(container, detail);
  }
}

function statBarRow(label, numVal, maxRef, unit = '') {
  const n = Number(numVal) || 0;
  const pct = Math.max(0, Math.min(100, Math.round((n / Math.max(1, maxRef)) * 100)));
  return el('div', { className: 'vstat-row' }, [
    el('span', { className: 'vstat-label', textContent: label }),
    el('div', { className: 'vstat-bar' }, [
      el('div', { className: 'vstat-fill', style: `width:${pct}%` }),
    ]),
    el('span', { className: 'vstat-val', textContent: `${n}${unit}` }),
  ]);
}

function renderOverviewTab(container, detail, onTriggerSkill) {
  const t = detail.tank;
  const s = detail.baseStats || {};

  const chips = el('div', { className: 'chip-row' }, [
    el('span', { className: 'meta-pill', textContent: `ID ${t.tankId}` }),
    el('span', { className: 'meta-pill', textContent: t.role }),
    el('span', { className: 'meta-pill', textContent: t.school }),
    el('span', { className: 'meta-pill', textContent: `Ext ${t.defaultExternalId}` }),
    t.hasMpBar || s.hasMpBar
      ? el('span', { className: 'meta-pill', textContent: `MP ${s.maxMp || 0}` })
      : null,
    t.retired
      ? el('span', { className: 'meta-pill', textContent: 'Retired' })
      : null,
  ]);
  container.appendChild(el('section', { className: 'insp-section' }, [chips]));

  container.appendChild(
    el('section', { className: 'insp-section' }, [
      el('h3', { textContent: `Base Stats · Lv.${s.levelRef || 5}` }),
      el('div', { className: 'vstat-list' }, [
        statBarRow('HP', s.hp, 2200),
        statBarRow('Attack', s.attack, 250),
        statBarRow('Energy', s.energyAttack, 250),
        statBarRow('Armor', s.armor, 120),
        statBarRow('E-Armor', s.energyArmor, 120),
        statBarRow('Speed', s.speed, 260),
        statBarRow('Range', s.fireRange, 900, 'px'),
        statBarRow('Reload', s.fireIntervalMs, 2000, 'ms'),
      ]),
    ]),
  );

  const skillList = el('div', { className: 'insp-skill-list' });
  for (const sk of detail.skills || []) {
    const btn = el(
      'button',
      {
        type: 'button',
        className: 'insp-skill-btn',
        title: sk.description || `${sk.name} (click to preview VFX)`,
        onClick: () => onTriggerSkill(sk),
      },
      [
        sk.iconUrl ? el('img', { src: sk.iconUrl, alt: sk.name }) : null,
        el('div', { className: 'insp-skill-meta' }, [
          el('div', { className: 'insp-skill-title', textContent: `[${sk.slot.toUpperCase()}] ${sk.name}` }),
          el('div', {
            className: 'insp-skill-sub',
            textContent: `CD ${sk.cooldownMs}ms · R ${sk.range || 0}`,
          }),
        ]),
      ],
    );
    skillList.appendChild(btn);
  }
  container.appendChild(
    el('section', { className: 'insp-section' }, [
      el('h3', { textContent: `Skills (${detail.skills?.length || 0})` }),
      skillList,
    ]),
  );
}

function renderAssetsTab(container, detail, onPreviewAsset) {
  const assets = detail.assets || [];
  const grouped = new Map();
  for (const [k] of GROUP_LABELS) grouped.set(k, []);
  for (const item of assets) {
    const key = grouped.has(item.group) ? item.group : 'other';
    grouped.get(key).push(item);
  }

  for (const [key, label] of GROUP_LABELS) {
    const list = grouped.get(key) || [];
    if (!list.length) continue;
    container.appendChild(el('div', { className: 'asset-group-title', textContent: `${label} (${list.length})` }));
    const grid = el('div', { className: 'asset-grid' });
    for (const item of list) {
      const dims = item.width && item.height ? `${item.width}x${item.height}` : 'audio/data';
      const tile = el('div', {
        className: 'asset-tile',
        title: `${item.semanticKey}\n${item.relativePath}\n${dims}`,
      });

      tile.appendChild(
        el('span', {
          className: `val-dot ${item.validationStatus === 'ok' ? 'ok' : 'error'}`,
          title: item.validationStatus,
        }),
      );

      if (item.mediaKind === 'image' && item.url) {
        tile.appendChild(
          el('img', {
            className: 'asset-preview-thumb',
            src: item.url,
            alt: item.filename,
            loading: 'lazy',
            onClick: () => onPreviewAsset(item),
          }),
        );
      } else {
        tile.appendChild(
          el('div', {
            className: 'asset-audio-badge',
            textContent: '🔊',
            onClick: () => onPreviewAsset(item),
          }),
        );
      }

      tile.appendChild(el('div', { className: 'asset-filename', textContent: item.filename }));

      const copyBtn = el('button', {
        type: 'button',
        className: 'btn-mini',
        textContent: 'Copy',
        onClick: () => copyText(item.relativePath, copyBtn),
      });
      tile.appendChild(
        el('div', { className: 'asset-tile-actions' }, [
          el('button', {
            type: 'button',
            className: 'btn-mini',
            textContent: item.mediaKind === 'audio' ? 'Play' : 'View',
            onClick: () => onPreviewAsset(item),
          }),
          copyBtn,
        ]),
      );

      if (item.animationMeta || item.relativePath) {
        const metaPayload = {
          path: item.relativePath,
          sha256: item.sha256 ? item.sha256.slice(0, 16) : undefined,
          ...(item.animationMeta || {}),
        };
        tile.appendChild(
          el('details', { className: 'meta-details' }, [
            el('summary', { textContent: 'Info' }),
            el('pre', { textContent: JSON.stringify(metaPayload, null, 2) }),
          ]),
        );
      }

      grid.appendChild(tile);
    }
    container.appendChild(grid);
  }
}

function renderDiagnosticsTab(container, detail) {
  const diag = detail.diagnostics || {};
  const errCount = diag.errorAssets ?? 0;
  const missCount = diag.unresolvedCount ?? 0;

  container.appendChild(
    el('section', { className: 'insp-section' }, [
      el('h3', { textContent: 'Asset Health' }),
      el('div', { className: 'kpi-grid' }, [
        el('div', { className: 'kpi-box' }, [
          el('div', { className: 'kpi-num', textContent: String(diag.totalAssets ?? 0) }),
          el('div', { className: 'kpi-lbl', textContent: 'Assets' }),
        ]),
        el('div', { className: 'kpi-box ok' }, [
          el('div', { className: 'kpi-num', textContent: String(diag.validAssets ?? 0) }),
          el('div', { className: 'kpi-lbl', textContent: 'Valid' }),
        ]),
        el('div', { className: `kpi-box ${errCount > 0 ? 'error' : 'ok'}` }, [
          el('div', { className: 'kpi-num', textContent: String(errCount) }),
          el('div', { className: 'kpi-lbl', textContent: 'Errors' }),
        ]),
        el('div', { className: `kpi-box ${missCount > 0 ? 'warn' : 'ok'}` }, [
          el('div', { className: 'kpi-num', textContent: String(missCount) }),
          el('div', { className: 'kpi-lbl', textContent: 'Missing' }),
        ]),
      ]),
    ]),
  );

  const unresSec = el('section', { className: 'insp-section' }, [
    el('h3', { textContent: `Unresolved (${detail.unresolved?.length || 0})` }),
  ]);
  if (!detail.unresolved?.length) {
    unresSec.appendChild(el('p', { className: 'fx-note', textContent: 'All references resolved cleanly.' }));
  } else {
    for (const row of detail.unresolved) {
      unresSec.appendChild(
        el('div', { className: 'insp-skill-btn' }, [
          el('div', { className: 'insp-skill-meta' }, [
            el('div', { className: 'insp-skill-title', textContent: row.semanticKey || row.logical || 'Unresolved' }),
            el('div', { className: 'insp-skill-sub', textContent: `${row.runtimeTarget || '—'} · ${row.reason || 'missing'}` }),
          ]),
        ]),
      );
    }
  }
  container.appendChild(unresSec);
}
