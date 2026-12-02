/**
 * Right-panel Inspector renderer for Tank Studio (Overview & Skills, Assets, Diagnostics).
 * Uses safe DOM creation without innerHTML interpolation of untrusted strings.
 */

const GROUP_LABELS = [
  ['body_cannon', 'Body & Cannon'],
  ['portraits', 'Portraits'],
  ['appearances', 'Appearances'],
  ['basic_attack', 'Basic Attack'],
  ['passive', 'Passive Abilities'],
  ['skills', 'Skill Slots'],
  ['projectiles', 'Projectiles'],
  ['buffs_effects', 'Buffs & Effects'],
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
    btn.textContent = 'Copied!';
  } catch {
    btn.textContent = 'Copy Failed';
  }
  window.setTimeout(() => {
    btn.textContent = prev;
  }, 1200);
}

export function renderInspector(container, detail, activeTab, { onPreviewAsset = () => {} } = {}) {
  container.replaceChildren();
  if (!detail) {
    container.appendChild(el('p', { className: 'empty-hint', textContent: 'Select a tank from the left panel.' }));
    return;
  }

  if (activeTab === 'overview') {
    renderOverviewTab(container, detail);
  } else if (activeTab === 'assets') {
    renderAssetsTab(container, detail, onPreviewAsset);
  } else {
    renderDiagnosticsTab(container, detail);
  }
}

function renderOverviewTab(container, detail) {
  const t = detail.tank;
  const s = detail.baseStats || {};

  const infoSec = el('section', { className: 'insp-section' }, [
    el('h3', { textContent: 'Tank Metadata' }),
    el('div', { className: 'stat-grid' }, [
      statRow('Tank ID', t.tankId),
      statRow('Slug', t.slug),
      statRow('Origin', t.origin),
      statRow('Status', t.status),
      statRow('Role', t.role),
      statRow('School', t.school),
      statRow('Action Class', t.actionClass || '—'),
      statRow('Default Ext', t.defaultExternalId),
      statRow('Borrowable E', t.borrowableE ? 'Yes' : 'No'),
      statRow('Practice Ready', t.practiceSupported ? 'Yes' : 'Disabled'),
    ]),
  ]);
  if (t.retired) {
    infoSec.appendChild(
      el('p', {
        className: 'fx-note',
        textContent: 'Retired legacy tank: available for developer inspection & practice only (preserved for PvE compatibility).',
      }),
    );
  } else if (t.practiceNote) {
    infoSec.appendChild(el('p', { className: 'fx-note', textContent: t.practiceNote }));
  }
  container.appendChild(infoSec);

  const statsSec = el('section', { className: 'insp-section' }, [
    el('h3', { textContent: `Authoritative Stats (Lv.${s.levelRef || 5})` }),
    el('div', { className: 'stat-grid' }, [
      statRow('HP', s.hp),
      statRow('Move Speed', s.speed),
      statRow('Attack (Phys)', s.attack),
      statRow('Energy Attack', s.energyAttack),
      statRow('Armor (Phys)', s.armor),
      statRow('Energy Armor', s.energyArmor),
      statRow('Fire Interval', `${s.fireIntervalMs || 0} ms`),
      statRow('Fire Range', `${s.fireRange || 0} px`),
      statRow('Collision Radius', `${s.collisionRadius || 36} px`),
      statRow('MP Bar', s.hasMpBar ? `${s.maxMp} (+${s.mpRecover}/s)` : 'No'),
    ]),
  ]);
  container.appendChild(statsSec);

  const skillsSec = el('section', { className: 'insp-section' }, [
    el('h3', { textContent: `Skills (${detail.skills?.length || 0})` }),
  ]);
  for (const sk of detail.skills || []) {
    const card = el('div', { className: 'skill-card' });
    const head = el('div', { className: 'skill-card-head' });
    if (sk.iconUrl) {
      head.appendChild(el('img', { src: sk.iconUrl, alt: sk.name }));
    }
    head.appendChild(
      el('div', {}, [
        el('div', { className: 'asset-filename', textContent: `[${sk.slot.toUpperCase()}] ${sk.name}` }),
        el('div', { className: 'asset-sub', textContent: `ID: ${sk.skillId} · ${sk.targetTypeLabel}` }),
      ]),
    );
    card.appendChild(head);
    const metaParts = [
      `CD: ${sk.cooldownMs}ms`,
      `Range: ${sk.range || 0}`,
      sk.selectRange ? `AoE: ${sk.selectRange}` : null,
      sk.castPrepMs ? `Windup: ${sk.castPrepMs}ms` : null,
      sk.maxCharges ? `Charges: ${sk.maxCharges} (${sk.rechargeMs}ms)` : null,
      sk.cost ? `Cost: ${sk.cost}` : null,
    ].filter(Boolean);
    card.appendChild(el('div', { className: 'asset-sub', textContent: metaParts.join(' · ') }));
    if (sk.description) {
      card.appendChild(el('div', { className: 'fx-note', textContent: sk.description }));
    }
    skillsSec.appendChild(card);
  }
  container.appendChild(skillsSec);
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
    for (const item of list) {
      const card = el('div', { className: 'asset-card' });
      const top = el('div', { className: 'asset-card-top' });
      if (item.mediaKind === 'image' && item.url) {
        top.appendChild(el('img', { className: 'asset-preview-thumb', src: item.url, alt: item.filename, loading: 'lazy' }));
      }
      const dims = item.width && item.height ? `${item.width}x${item.height}` : 'audio/data';
      const framesText = item.frameCount ? ` · ${item.frameCount}f` : '';
      const infoBits = [
        `key: ${item.semanticKey}`,
        item.runtimeId ? `id: ${item.runtimeId}` : null,
        item.associatedSkill ? `skill: ${item.associatedSkill}` : null,
        item.associatedAppearance ? `ext: ${item.associatedAppearance}` : null,
        `${dims}${framesText}`,
        item.shared ? 'shared' : item.provenance,
      ].filter(Boolean);
      top.appendChild(
        el('div', { className: 'asset-title-col' }, [
          el('div', { className: 'asset-filename', textContent: item.filename }),
          el('div', { className: 'asset-sub', textContent: infoBits.join(' · ') }),
        ]),
      );
      top.appendChild(el('span', { className: `val-dot ${item.validationStatus === 'ok' ? 'ok' : 'error'}`, title: item.validationStatus }));
      card.appendChild(top);

      const copyBtn = el('button', {
        type: 'button',
        className: 'btn-mini',
        textContent: 'Copy Path',
        onClick: () => copyText(item.relativePath, copyBtn),
      });
      card.appendChild(
        el('div', { className: 'asset-path-row' }, [
          el('code', { textContent: item.relativePath, title: item.relativePath }),
          copyBtn,
        ]),
      );

      const actions = el('div', { className: 'asset-actions' });
      actions.appendChild(
        el('button', {
          type: 'button',
          className: 'btn-mini',
          textContent: item.mediaKind === 'audio' ? 'Play Audio' : 'Preview',
          onClick: () => onPreviewAsset(item),
        }),
      );
      if (item.sha256) {
        actions.appendChild(el('span', { className: 'asset-sub', textContent: `sha256: ${item.sha256.slice(0, 12)}…` }));
      }
      card.appendChild(actions);

      if (item.animationMeta) {
        const pre = el('pre', { textContent: JSON.stringify(item.animationMeta, null, 2) });
        const det = el('details', { className: 'meta-details' }, [
          el('summary', { textContent: 'Animation Metadata (.meta.json)' }),
          pre,
        ]);
        card.appendChild(det);
      }
      container.appendChild(card);
    }
  }
}

function renderDiagnosticsTab(container, detail) {
  const diag = detail.diagnostics || {};
  container.appendChild(
    el('section', { className: 'insp-section' }, [
      el('h3', { textContent: 'Asset Validation Diagnostics' }),
      el('div', { className: 'stat-grid' }, [
        statRow('Total Organized Assets', diag.totalAssets ?? 0),
        statRow('Verified Valid', diag.validAssets ?? 0),
        statRow('Validation Errors', diag.errorAssets ?? 0),
        statRow('Unresolved Upstream', diag.unresolvedCount ?? 0),
        statRow('Retired (Inspection Only)', diag.retiredInspectionOnly ? 'Yes' : 'No'),
      ]),
    ]),
  );

  const unresSec = el('section', { className: 'insp-section' }, [
    el('h3', { textContent: `Unresolved / Missing Resources (${detail.unresolved?.length || 0})` }),
  ]);
  if (!detail.unresolved?.length) {
    unresSec.appendChild(el('p', { className: 'fx-note', textContent: 'All authoritative references resolved cleanly.' }));
  } else {
    for (const row of detail.unresolved) {
      unresSec.appendChild(
        el('div', { className: 'asset-card' }, [
          el('div', { className: 'asset-filename', textContent: row.semanticKey || row.logical || 'Unresolved' }),
          el('div', { className: 'asset-sub', textContent: `Target: ${row.runtimeTarget || '—'} · Reason: ${row.reason || 'missing'}` }),
        ]),
      );
    }
  }
  container.appendChild(unresSec);
}

function statRow(label, value) {
  return el('div', { className: 'stat-row' }, [
    el('span', { className: 'muted-count', textContent: String(label) }),
    el('strong', { textContent: String(value ?? '—') }),
  ]);
}
