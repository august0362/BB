const ENTRY_IMAGES = [
  'lobby.background', 'lobby.platform', 'lobby.tankNameBackground', 'lobby.switchTank',
  'lobby.pvp', 'lobby.pve', 'lobby.league', 'lobby.guildWarDisabled',
  'lobby.shop', 'lobby.rank', 'lobby.guild', 'lobby.shopCover',
  'currency.background', 'currency.plus', 'currency.payment', 'currency.money',
  'currency.coupon', 'currency.gold', 'currency.diamond',
  'navigation.backgroundLarge', 'navigation.backgroundXL', 'navigation.background',
  'navigation.shop', 'navigation.shopLabel', 'navigation.militaryRank', 'navigation.crystal',
  'navigation.blue', 'navigation.tankLabel', 'navigation.bagLabel',
  'chrome.friend', 'chrome.helper', 'chrome.settingBackground', 'chrome.socialIcon',
  'chrome.questIcon', 'chrome.bar_01', 'chrome.bar_02', 'chrome.bar_03',
  'public.returnBackground', 'public.returnSmall', 'public.return', 'public.settings',
  'public.settingsIcon', 'zh_CN/gui_summer/controls/main/worldBoss.png',
  'loading.background', 'loading.shadow', 'loading.versus', 'loading.hexagon',
  'loading.selfHexagon', 'loading.progress', 'loading.progressTrack', 'loading.map19Mini',
  'flow.chatbghead', 'flow.chatbgmid', 'flow.chatbgtail', 'flow.chat_enter',
];

const ESSENTIAL_IMAGES = [
  'lobby.background', 'lobby.platform', 'loading.background', 'loading.shadow', 'loading.versus',
];

function portraitImages(assets, tank) {
  if (!tank) return [];
  const portrait = assets.portraitForTank(tank, { size: 200, animate: false });
  const urls = Array.from(portrait.querySelectorAll('img[src]'), image => image.src);
  for (const layer of portrait.querySelectorAll('[style]')) {
    const match = /^url\("(.+)"\)$/.exec(layer.style.backgroundImage);
    if (match) urls.push(match[1]);
  }
  portrait.dispose?.();
  return urls.map(url => ({ url }));
}

export async function loadEntryAssets(ui, getTank, warmBattleCatalog = () => {}) {
  const panel = document.createElement('section');
  panel.className = 'vie-asset-loading';
  panel.setAttribute('aria-label', 'Chuẩn bị vào game');
  const heading = document.createElement('h1');
  heading.textContent = 'Chuẩn bị vào game';
  const message = document.createElement('p');
  message.setAttribute('role', 'status');
  message.textContent = 'Đang đọc danh mục tài nguyên…';
  const progress = document.createElement('progress');
  progress.setAttribute('aria-label', 'Tiến độ tải tài nguyên');
  const count = document.createElement('span');
  count.className = 'vie-asset-loading-count';
  count.setAttribute('aria-hidden', 'true');
  panel.append(heading, message, progress, count);
  ui.loginBox.append(panel);
  ui.host.dataset.assetLoading = 'true';

  try {
    await ui.assets.load();
    const tank = getTank();
    const candidates = [
      ...ENTRY_IMAGES.map(key => ui.assets.get(key)),
      ui.assets.get(`chrome.tankLevel${Math.min(11, tank?.level || 1)}`),
      ...portraitImages(ui.assets, tank),
    ];
    const images = new Map();
    for (const image of candidates) {
      const url = image?.stillUrl || image?.url;
      if (/\.(?:png|jpe?g|webp)(?:$|[?#])/i.test(url || '')) images.set(url, image);
    }
    const essentials = new Set(ESSENTIAL_IMAGES.map(key => {
      const asset = ui.assets.get(key);
      return asset?.stillUrl || asset?.url;
    }));
    if (essentials.has(undefined)) throw new Error('Thiếu ảnh nền hoặc ảnh màn vào trận.');

    message.textContent = 'Đang tải ảnh sảnh, tank và màn vào trận…';
    progress.max = images.size;
    progress.value = 0;
    const showCount = () => { count.textContent = `${progress.value} / ${progress.max} ảnh`; };
    showCount();
    const downloads = Array.from(images, async ([url, image]) => {
      const [decoded] = await ui.assets.preloadImages([image]);
      progress.value += 1;
      showCount();
      return decoded || !essentials.has(url);
    });
    warmBattleCatalog();
    const results = await Promise.all(downloads);
    if (results.includes(false)) throw new Error('Không tải được ảnh chính của game. Hãy tải lại.');
  } finally {
    panel.remove();
    delete ui.host.dataset.assetLoading;
  }
}

const MAX_OPENING_BYTES = 6 * 1024 * 1024;
const MAX_OPENING_FILES = 6;

export function versionedAssetURL(asset) {
  return `${asset.url}${asset.url.includes('?') ? '&' : '?'}v=${asset.sha256}`;
}

export class OpeningAssets {
  constructor(key) {
    this.key = key;
    this.controller = new AbortController();
    this.downloads = new Map();
    this.bytes = 0;
  }

  add(resources, resolvePath) {
    if (this.controller.signal.aborted || this.started) return;
    for (const asset of resources) {
      if (!asset?.url || !/^[a-f0-9]{64}$/i.test(asset.sha256 || '') || !(asset.bytes > 0)) continue;
      const url = resolvePath(versionedAssetURL(asset));
      if (this.downloads.has(url) || this.bytes + asset.bytes > MAX_OPENING_BYTES) continue;
      if (this.downloads.size === MAX_OPENING_FILES) break;
      this.bytes += asset.bytes;
      const signal = AbortSignal.any([this.controller.signal, AbortSignal.timeout(12000)]);
      const download = fetch(url, { cache: 'force-cache', priority: 'low', signal })
        .then(response => response.ok ? response.arrayBuffer() : null)
        .catch(() => null);
      this.downloads.set(url, download);
    }
  }

  get(url) {
    return this.downloads.get(url);
  }

  cancel() {
    this.controller.abort();
    this.downloads.clear();
  }
}
