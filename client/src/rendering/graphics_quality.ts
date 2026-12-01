import type { GraphicsQualityPreference, QualityTier, StorageLike } from '../types/runtime.ts';

const QUALITY_STORAGE_KEY = 'bb-graphics-quality';
const VALID_QUALITIES: ReadonlyArray<GraphicsQualityPreference> = ['auto', 'low', 'medium', 'high'];

export function graphicsQualityPreference(storage?: StorageLike | null): GraphicsQualityPreference {
  try {
    const raw = (storage ?? globalThis.localStorage)?.getItem(QUALITY_STORAGE_KEY);
    if (raw === 'auto' || raw === 'low' || raw === 'medium' || raw === 'high') {
      return raw;
    }
    return 'auto';
  } catch {
    return 'auto';
  }
}

export function saveGraphicsQualityPreference(
  value: GraphicsQualityPreference,
  storage?: StorageLike | null,
): void {
  if (!VALID_QUALITIES.includes(value)) {
    throw new Error('Chất lượng đồ họa không hợp lệ.');
  }
  try {
    (storage ?? globalThis.localStorage)?.setItem(QUALITY_STORAGE_KEY, value);
  } catch {
    throw new Error('Trình duyệt chưa cho lưu cài đặt chất lượng đồ họa.');
  }
}

export function resolveEffectiveQuality(
  preference: GraphicsQualityPreference,
  currentAutoQuality: QualityTier,
  p95DrawMs: number | null | undefined,
): QualityTier {
  if (preference === 'high' || preference === 'medium' || preference === 'low') {
    return preference;
  }
  if (typeof p95DrawMs !== 'number' || !Number.isFinite(p95DrawMs)) {
    return currentAutoQuality;
  }
  if (p95DrawMs > 22) return 'low';
  if (p95DrawMs < 12) return 'high';
  return currentAutoQuality;
}
