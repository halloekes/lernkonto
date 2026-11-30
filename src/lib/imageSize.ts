export const MAX_EDGE = 2000;
export const JPEG_QUALITY = 0.85;

/** Zielgröße: lange Kante höchstens maxEdge, nie vergrößern. */
export function targetSize(width: number, height: number, maxEdge = MAX_EDGE): { width: number; height: number } {
  const scale = Math.min(1, maxEdge / Math.max(width, height));
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}
