import {element} from '../../core/dom_helpers.js';

// These three legacy head aliases are direction/animation sprite sheets,
// verified against the original PNG bytes. Use the existing tank portrait
// for them instead of displaying or shrinking an entire sheet.
const SHEET_HEADS=new Set([
  '872a6e8cd61cbef9adf438c5be6a9c75062b7f6977dfc02ddfe20b93456e4265',
  '2c4284dac2ace34473cb4865233324cbabd0fd6e82803662f07138bc51310963',
  '1a7f74301f1b2f1b7b38177f49c678da2d99c0976ee7377ce0312dce752ea9d2',
]);
export function selectionHeadIsSheet(asset){return SHEET_HEADS.has(asset?.sha256);}

export function matchRosterPortrait(assets, tank, {size, height = size, fitBox}) {
  const portrait = assets.selectionHeadForTank(tank, {size, height, fitBox, animate: true})
    || assets.portraitForTank(tank, {size, fitBox, animate: true, selectionPose: true});
  portrait.classList.add('m8-roster-portrait');
  return portrait;
}

export function fitPreviewBounds(bounds, box) {
  const scale = Math.min(box.width / bounds.width, box.height / bounds.height);
  return {
    scale,
    x: box.left + (box.width - bounds.width * scale) / 2 - bounds.left * scale,
    y: box.top + (box.height - bounds.height * scale) / 2 - bounds.top * scale,
  };
}

export function portraitAnimationBounds(sequence, offset = [0, 0]) {
  let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity;
  for (const layer of sequence.layers || [sequence]) {
    const raster = Number(layer.rasterScale ?? sequence.rasterScale) || 1;
    for (const frame of layer.frames || []) {
      if (!frame || frame.empty || !frame.w || !frame.h) continue;
      const x = (Number(frame.offsetX) || 0) + offset[0];
      const y = (Number(frame.offsetY) || 0) + offset[1];
      left = Math.min(left, x); top = Math.min(top, y);
      right = Math.max(right, x + (frame.nativeW ?? frame.w / raster));
      bottom = Math.max(bottom, y + (frame.nativeH ?? frame.h / raster));
    }
  }
  return right > left && bottom > top ? {left, top, width: right - left, height: bottom - top} : null;
}

/** Fit portraits to a stable pose even while their effects play. A later
 * flash or trail can extend beyond the tank silhouette. */
export function selectionPortraitPose(sequence) {
  return {...sequence, layers: (sequence.layers || [sequence]).map(layer => {
    const first = layer.frames?.find(frame => frame && !frame.empty && frame.w > 0 && frame.h > 0);
    return {...layer, frames: first ? [first] : []};
  })};
}

export function bitmapAlphaBounds(pixels, width, height, trim = 0) {
  const columns = new Float32Array(width), rows = new Float32Array(height);
  let weight = 0;
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const alpha = pixels[(y * width + x) * 4 + 3];
    if (alpha < 24) continue;
    columns[x] += alpha; rows[y] += alpha;
    weight += alpha;
  }
  if (!weight) return null;
  const cutoff = weight * trim;
  const interval = sums => {
    let low = 0, high = sums.length - 1, crossed = 0;
    while (low < high && (crossed += sums[low]) <= cutoff) low++;
    crossed = 0;
    while (high > low && (crossed += sums[high]) <= cutoff) high--;
    return [low, high - low + 1];
  };
  const [left, w] = interval(columns), [top, h] = interval(rows);
  return {left, top, width: w, height: h};
}

/** Keep the complete movie/bitmap at its original aspect and frame rate.
 * Scale a fixed viewport once, not individual animation frames (no pumping).
 * Names start at y=74 in the 178x98 team card and remain outside this clip.
 */
export function fitSelectionPreview(content,bounds={left:0,top:0,width:200,height:200},
  {size=178,height:hostHeight=74,fitBox={left:49,top:2,width:80,height:70}}={}) {
  const {left=0,top=0,width,height}=bounds;
  if(!content||![left,top,width,height].every(Number.isFinite)||width<=0||height<=0)return null;
  const host=element('span',null,'m8132-selection-preview');
  const {x,y,scale}=fitPreviewBounds({left,top,width,height},fitBox);
  Object.assign(host.style,{position:'relative',display:'inline-block',width:`${size}px`,height:`${hostHeight}px`,overflow:'hidden',pointerEvents:'none'});
  Object.assign(content.style,{position:'absolute',left:`${x}px`,
    top:`${y}px`,transformOrigin:'0 0',transform:`scale(${scale})`,
    maxWidth:'none',maxHeight:'none',pointerEvents:'none'});
  host.dataset.previewScale=String(scale);host.append(content);
  host.dispose=()=>content.dispose?.();
  return host;
}
