export const MAP_PING_TYPES = Object.freeze({
  1: {label: 'Tập hợp', icon: '◎', color: '#6ee7ff'},
  2: {label: 'Rút lui', icon: '↓', color: '#ffb869'},
  3: {label: 'Tấn công', icon: '✦', color: '#ff8585'},
  4: {label: 'Cẩn thận', icon: '!', color: '#ffe575'},
});

export const MAP_PING_DURATION_MS = 4000;

export function minimapBounds(width, height, native) {
  return native ? {left: 0, top: height - 211, size: 200}
    : {left: width - 124, top: height - 124, size: 112};
}

export function minimapWorldPoint(rect, map, clientX, clientY) {
  const fraction = (offset, size) => Math.max(0, Math.min(1, offset / size));
  return {x: Math.round(map.width * fraction(clientX - rect.left, rect.width)),
    y: Math.round(map.height * fraction(clientY - rect.top, rect.height))};
}
