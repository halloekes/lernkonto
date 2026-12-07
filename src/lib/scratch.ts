// Notizblock (docs/DECISIONS.md 111): Striche in logischen Koordinaten (Breite immer 1000), damit Zeichnungen
// beim Aufziehen, Vollbild oder Drehen erhalten bleiben. Gespeichert pro Einheit und Aufgabe im Gerät (localStorage).
// Reine Funktionen, getestet in lib.test.ts.

export const LOGICAL_WIDTH = 1000;
export const GRID = 40;
export type Tool = "pen" | "eraser";

export interface Stroke {
  tool: Tool;
  /** [x, y] in logischen Einheiten */
  points: [number, number][];
}

export interface ScratchState {
  strokes: Stroke[];
  /** Höhe der Fläche in logischen Einheiten */
  height: number;
  /** zählt jede Änderung – damit nur Neues hochgeladen wird */
  version: number;
}

export const EMPTY: ScratchState = { strokes: [], height: 700, version: 0 };
export const MIN_HEIGHT = 400;
export const MAX_HEIGHT = 4000;

export const scratchKey = (sessionId: string, idx: number) => `scratch:${sessionId}:${idx}`;

export function loadScratch(sessionId: string, idx: number, store: Pick<Storage, "getItem"> = localStorage): ScratchState {
  try {
    const raw = store.getItem(scratchKey(sessionId, idx));
    if (!raw) return EMPTY;
    const s = JSON.parse(raw) as ScratchState;
    if (!Array.isArray(s.strokes)) return EMPTY;
    return { strokes: s.strokes, height: clampHeight(s.height), version: Number(s.version) || 0 };
  } catch {
    return EMPTY;
  }
}

export function saveScratch(sessionId: string, idx: number, s: ScratchState, store: Pick<Storage, "setItem"> = localStorage) {
  try {
    store.setItem(scratchKey(sessionId, idx), JSON.stringify(s));
  } catch {
    // Speicher voll: Zeichnung bleibt bis zum Neuladen erhalten
  }
}

export function clampHeight(h: number): number {
  return Math.min(MAX_HEIGHT, Math.max(MIN_HEIGHT, Math.round(Number(h) || EMPTY.height)));
}

/** Steht etwas auf dem Block? (Nur Radierer oder leere Striche zählen nicht.) */
export function hasInk(s: ScratchState): boolean {
  return s.strokes.some((k) => k.tool === "pen" && k.points.length > 0);
}

export function addStroke(s: ScratchState, k: Stroke): ScratchState {
  return { ...s, strokes: [...s.strokes, k], version: s.version + 1 };
}
export function undo(s: ScratchState): ScratchState {
  return s.strokes.length ? { ...s, strokes: s.strokes.slice(0, -1), version: s.version + 1 } : s;
}
export function clear(s: ScratchState): ScratchState {
  return s.strokes.length ? { ...s, strokes: [], version: s.version + 1 } : s;
}

/** Bildschirm-Pixel (relativ zur Fläche) → logische Einheiten. */
export function toLogical(x: number, y: number, cssWidth: number): [number, number] {
  const k = LOGICAL_WIDTH / Math.max(1, cssWidth);
  return [Math.round(x * k * 10) / 10, Math.round(y * k * 10) / 10];
}

/** Striche auf einen 2D-Kontext zeichnen (Maßstab: Pixel pro logische Einheit). Radierer nimmt Tinte weg. */
export function drawStrokes(ctx: CanvasRenderingContext2D, strokes: Stroke[], scale: number) {
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  for (const k of strokes) {
    if (!k.points.length) continue;
    ctx.globalCompositeOperation = k.tool === "eraser" ? "destination-out" : "source-over";
    ctx.strokeStyle = "#1d2a44";
    ctx.fillStyle = "#1d2a44";
    ctx.lineWidth = (k.tool === "eraser" ? 34 : 4.5) * scale;
    if (k.points.length === 1) {
      const [x, y] = k.points[0];
      ctx.beginPath();
      ctx.arc(x * scale, y * scale, ctx.lineWidth / 2, 0, Math.PI * 2);
      ctx.fill();
      continue;
    }
    ctx.beginPath();
    ctx.moveTo(k.points[0][0] * scale, k.points[0][1] * scale);
    for (const [x, y] of k.points.slice(1)) ctx.lineTo(x * scale, y * scale);
    ctx.stroke();
  }
  ctx.globalCompositeOperation = "source-over";
}

/** Karo-Raster (dezent). */
export function drawGrid(ctx: CanvasRenderingContext2D, width: number, height: number, scale: number) {
  ctx.strokeStyle = "#dfe6f2";
  ctx.lineWidth = 1;
  const step = GRID * scale;
  ctx.beginPath();
  for (let x = step; x < width; x += step) { ctx.moveTo(Math.round(x) + 0.5, 0); ctx.lineTo(Math.round(x) + 0.5, height); }
  for (let y = step; y < height; y += step) { ctx.moveTo(0, Math.round(y) + 0.5); ctx.lineTo(width, Math.round(y) + 0.5); }
  ctx.stroke();
}

/** Unterste beschriebene Stelle (für den Export: nur bis dorthin plus Rand). */
export function inkBottom(s: ScratchState): number {
  let max = 0;
  for (const k of s.strokes) if (k.tool === "pen") for (const [, y] of k.points) max = Math.max(max, y);
  return max;
}
