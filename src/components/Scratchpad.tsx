// Notizblock pro Aufgabe (docs/DECISIONS.md 111): weiße Fläche mit Karo-Raster für Nebenrechnungen mit Finger
// oder Stift (Pointer Events, Apple Pencil inklusive). Beim Zeichnen scrollt die Seite nicht (touch-action: none).
// Werkzeuge: Stift, Radierer, Rückgängig, Alles löschen. Höhe zum Aufziehen, Vollbild fürs iPhone.
// Inhalt bleibt pro Aufgabe im Gerät gespeichert, solange die Einheit läuft (auch nach Neuladen).
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type PointerEvent as RPointerEvent } from "react";
import {
  addStroke, clampHeight, clear, drawGrid, drawStrokes, inkBottom, LOGICAL_WIDTH, toLogical, undo, type ScratchState, type Stroke, type Tool,
} from "../lib/scratch";
import {
  SCRATCH_CLEAR, SCRATCH_CLOSE, SCRATCH_ERASER, SCRATCH_FULL, SCRATCH_NOTE, SCRATCH_PEN, SCRATCH_SMALL, SCRATCH_TITLE, SCRATCH_UNDO,
} from "../lib/wording";

interface Props {
  value: ScratchState;
  onChange: (s: ScratchState) => void;
  onClose: () => void;
  idx: number;
}

export function Scratchpad({ value, onChange, onClose, idx }: Props) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [tool, setTool] = useState<Tool>("pen");
  const [full, setFull] = useState(false);
  const [cssWidth, setCssWidth] = useState(0);
  const drawing = useRef<{ id: number; type: string; stroke: Stroke } | null>(null);
  const valueRef = useRef(value);
  valueRef.current = value;

  const scale = cssWidth / LOGICAL_WIDTH;
  const cssHeight = full ? 0 : Math.round(value.height * scale);

  const paint = useCallback(() => {
    const c = canvasRef.current;
    if (!c || !cssWidth) return;
    const dpr = window.devicePixelRatio || 1;
    const w = c.clientWidth, h = c.clientHeight;
    if (c.width !== Math.round(w * dpr) || c.height !== Math.round(h * dpr)) {
      c.width = Math.round(w * dpr);
      c.height = Math.round(h * dpr);
    }
    const ctx = c.getContext("2d");
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    const strokes = drawing.current ? [...valueRef.current.strokes, drawing.current.stroke] : valueRef.current.strokes;
    drawStrokes(ctx, strokes, w / LOGICAL_WIDTH);
  }, [cssWidth]);

  // Breite messen (Drehen, Vollbild)
  useLayoutEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const measure = () => setCssWidth(el.clientWidth);
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [full]);

  useEffect(() => { paint(); }, [paint, value, cssHeight, full]);

  // Vollbild: Seite darunter nicht scrollen
  useEffect(() => {
    if (!full) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.body.style.overflow = prev; };
  }, [full]);

  function point(e: RPointerEvent<HTMLCanvasElement> | PointerEvent): [number, number] {
    const r = canvasRef.current!.getBoundingClientRect();
    return toLogical(e.clientX - r.left, e.clientY - r.top, r.width);
  }

  /** Gehört das Ereignis zum laufenden Strich? Finger über die Kennung; Maus und Stift gibt es nur einmal
   *  (WebKit liefert bei Maus/Stift nicht immer dieselbe pointerId für down/move/up). */
  function mine(e: { pointerId: number; pointerType: string }): boolean {
    const d = drawing.current;
    if (!d) return false;
    return d.id === e.pointerId || (e.pointerType !== "touch" && d.type === e.pointerType);
  }
  function commit() {
    const d = drawing.current;
    if (!d) return;
    drawing.current = null;
    const next = addStroke(valueRef.current, d.stroke);
    // im Vollbild unterhalb gezeichnet: Fläche wächst mit
    const bottom = Math.max(...d.stroke.points.map((p) => p[1]));
    onChange(bottom + 40 > next.height ? { ...next, height: clampHeight(bottom + 80) } : next);
  }

  function down(e: RPointerEvent<HTMLCanvasElement>) {
    if (drawing.current) {
      if (e.pointerType === "touch" && drawing.current.type === "touch") return; // nur ein Finger zeichnet
      commit(); // verpasstes Loslassen (Maus/Stift): alten Strich abschließen
    }
    if (e.pointerType === "mouse" && e.button !== 0) return;
    e.preventDefault();
    try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* ohne Capture geht es auch */ }
    drawing.current = { id: e.pointerId, type: e.pointerType, stroke: { tool, points: [point(e)] } };
    paint();
  }
  function move(e: RPointerEvent<HTMLCanvasElement>) {
    const d = drawing.current;
    if (!d || !mine(e)) return;
    e.preventDefault();
    const events = typeof e.nativeEvent.getCoalescedEvents === "function" ? e.nativeEvent.getCoalescedEvents() : [];
    for (const ev of events.length ? events : [e.nativeEvent]) d.stroke.points.push(point(ev));
    paint();
  }
  function up(e: { pointerId: number; pointerType: string }) {
    if (mine(e)) commit();
  }

  // Loslassen außerhalb der Fläche (ohne Capture) trotzdem mitbekommen
  useEffect(() => {
    const onUp = (e: PointerEvent) => up(e);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
    return () => {
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
    };
  });

  // Höhe aufziehen (Griff unten)
  const resizing = useRef<{ startY: number; startH: number } | null>(null);
  function gripDown(e: RPointerEvent<HTMLDivElement>) {
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    resizing.current = { startY: e.clientY, startH: value.height };
  }
  function gripMove(e: RPointerEvent<HTMLDivElement>) {
    if (!resizing.current || !scale) return;
    const h = clampHeight(resizing.current.startH + (e.clientY - resizing.current.startY) / scale);
    if (h !== valueRef.current.height) onChange({ ...valueRef.current, height: h });
  }
  function gripUp() {
    resizing.current = null;
  }

  return (
    <section className={`scratchpad${full ? " full" : ""}`} aria-label={`${SCRATCH_TITLE} zu Aufgabe ${idx}`} data-testid="scratchpad">
      <div className="scratch-tools" role="toolbar" aria-label="Werkzeuge">
        <button type="button" className={tool === "pen" ? "on" : ""} aria-pressed={tool === "pen"} onClick={() => setTool("pen")}>✏️ {SCRATCH_PEN}</button>
        <button type="button" className={tool === "eraser" ? "on" : ""} aria-pressed={tool === "eraser"} onClick={() => setTool("eraser")}>🧽 {SCRATCH_ERASER}</button>
        <button type="button" onClick={() => onChange(undo(value))} disabled={!value.strokes.length}>↩︎ {SCRATCH_UNDO}</button>
        <button type="button" onClick={() => { if (window.confirm("Alles auf dem Notizblock löschen?")) onChange(clear(value)); }} disabled={!value.strokes.length}>🗑 {SCRATCH_CLEAR}</button>
        <span className="spacer" />
        <button type="button" onClick={() => setFull(!full)}>{full ? `⤡ ${SCRATCH_SMALL}` : `⤢ ${SCRATCH_FULL}`}</button>
        {full && <button type="button" onClick={() => { setFull(false); onClose(); }}>✕ {SCRATCH_CLOSE}</button>}
      </div>
      <div className="scratch-paper" ref={wrapRef}
        style={{ ...(full ? {} : { height: cssHeight || undefined }), backgroundSize: `${Math.max(8, 40 * scale)}px ${Math.max(8, 40 * scale)}px` }}>
        <canvas
          ref={canvasRef}
          data-testid="scratch-canvas"
          className={tool === "eraser" ? "erasing" : ""}
          onPointerDown={down}
          onPointerMove={move}
          onPointerUp={up}
          onPointerCancel={up}
          onLostPointerCapture={up}
          onContextMenu={(e) => e.preventDefault()}
        />
      </div>
      {!full && (
        <div className="scratch-grip" role="separator" aria-label="Höhe ändern" aria-orientation="horizontal"
          onPointerDown={gripDown} onPointerMove={gripMove} onPointerUp={gripUp} onPointerCancel={gripUp}>
          <span aria-hidden="true">═</span>
        </div>
      )}
      <p className="muted small" style={{ margin: "4px 0 0" }}>{SCRATCH_NOTE}</p>
    </section>
  );
}

/** Notizblock als JPEG (weiß, mit Raster), nur bis zur untersten Zeichnung; Breite 1000 px. */
export async function scratchToJpeg(s: ScratchState): Promise<Blob> {
  const width = LOGICAL_WIDTH;
  const height = Math.max(200, Math.min(s.height, Math.ceil(inkBottom(s) + 60)));
  const ink = document.createElement("canvas");
  ink.width = width;
  ink.height = height;
  const ictx = ink.getContext("2d")!;
  drawStrokes(ictx, s.strokes, 1);
  const out = document.createElement("canvas");
  out.width = width;
  out.height = height;
  const ctx = out.getContext("2d")!;
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, width, height);
  drawGrid(ctx, width, height, 1);
  ctx.drawImage(ink, 0, 0);
  return await new Promise<Blob>((resolve, reject) => out.toBlob((b) => (b ? resolve(b) : reject(new Error("JPEG fehlgeschlagen"))), "image/jpeg", 0.85));
}
