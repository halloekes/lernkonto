// Mehrzeiliges Eingabefeld, das mit dem Text mitwächst (auch bei Diktat, weil die Höhe bei jedem neuen
// Wert neu berechnet wird). Obergrenze ca. 40 % der sichtbaren Bildschirmhöhe; darüber scrollt das Feld selbst.
// Beim Tippen bleibt die Cursorzeile sichtbar, auch wenn die Tastatur offen ist (visualViewport).
import { useCallback, useEffect, useLayoutEffect, useRef, type KeyboardEvent, type TextareaHTMLAttributes } from "react";

/** Anteil der sichtbaren Höhe, bis zu dem das Feld wächst. */
export const MAX_SHARE = 0.4;

/** Höhe in Pixeln: so hoch wie der Inhalt, höchstens `max` (reine Funktion, getestet). */
export function growHeight(scrollHeight: number, borders: number, max: number): { height: number; scroll: boolean } {
  const want = scrollHeight + borders;
  return want > max ? { height: Math.max(max, 0), scroll: true } : { height: want, scroll: false };
}

function viewportHeight(): number {
  return window.visualViewport?.height ?? window.innerHeight;
}

interface Props extends TextareaHTMLAttributes<HTMLTextAreaElement> {
  value: string;
  /** Enter schickt das Formular ab (Umschalt+Enter macht eine neue Zeile) – für kurze Antworten. */
  submitOnEnter?: boolean;
}

export function AutoTextarea({ submitOnEnter, className, onKeyDown, onFocus, rows, ...rest }: Props) {
  const ref = useRef<HTMLTextAreaElement>(null);

  const fit = useCallback(() => {
    const el = ref.current;
    if (!el) return;
    // Maximal 40 % des sichtbaren Bereichs (bei offener Tastatur ist der kleiner)
    const max = Math.round(Math.max(viewportHeight(), window.innerHeight * 0.5) * MAX_SHARE);
    el.style.height = "auto";
    const borders = el.offsetHeight - el.clientHeight;
    const { height, scroll } = growHeight(el.scrollHeight, borders, max);
    el.style.height = `${height}px`;
    el.style.overflowY = scroll ? "auto" : "hidden";
  }, []);

  /** Cursorzeile sichtbar halten: Feld in den sichtbaren Bereich holen. */
  const keepVisible = useCallback(() => {
    const el = ref.current;
    if (!el || document.activeElement !== el) return;
    const vv = window.visualViewport;
    const rect = el.getBoundingClientRect();
    const bottom = (vv ? vv.offsetTop + vv.height : window.innerHeight) - 8;
    if (rect.bottom > bottom || rect.top < 0) el.scrollIntoView({ block: "nearest" });
    // Bei Text am Ende: im Feld ganz nach unten, damit die letzte (Cursor-)Zeile zu sehen ist
    if (el.selectionEnd === el.value.length) el.scrollTop = el.scrollHeight;
  }, []);

  useLayoutEffect(() => {
    fit();
    keepVisible();
  }, [rest.value, fit, keepVisible]);

  useEffect(() => {
    const onResize = () => {
      fit();
      keepVisible();
    };
    window.addEventListener("resize", onResize);
    window.visualViewport?.addEventListener("resize", onResize);
    return () => {
      window.removeEventListener("resize", onResize);
      window.visualViewport?.removeEventListener("resize", onResize);
    };
  }, [fit, keepVisible]);

  function keyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    onKeyDown?.(e);
    if (e.defaultPrevented) return;
    if (submitOnEnter && e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      e.currentTarget.form?.requestSubmit();
    }
  }

  return (
    <textarea
      ref={ref}
      rows={rows ?? 1}
      className={className ? `auto-grow ${className}` : "auto-grow"}
      onKeyDown={keyDown}
      onFocus={(e) => {
        onFocus?.(e);
        // iOS schiebt die Tastatur erst nach dem Fokus hoch
        window.setTimeout(keepVisible, 300);
      }}
      {...rest}
    />
  );
}
