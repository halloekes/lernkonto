// Mikrofon-Knopf im Textfeld (Diktieren). Umschließt ein <textarea> oder <input> und schreibt den
// erkannten Text live ins Feld; danach bleibt alles normal editierbar. Nochmal tippen beendet.
// Kann der Browser es nicht (z. B. iPhone-Home-Bildschirm-App) oder scheitert die Erkennung, gibt es
// den Hinweis aufs Tastatur-Mikrofon und das Feld bekommt den Fokus, damit die Tastatur aufgeht.
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import {
  combine, denied, isAndroid, joinPieces, KEYBOARD_HINT, problemFor, recognitionCtor, remembersDenial, setDenied, syncPermission,
  transcriptOf, type Recognition,
} from "../lib/dictation";

let active: { stop: () => void } | null = null; // immer nur ein Feld hört zu

interface Props {
  value: string;
  onText: (text: string) => void;
  maxLength?: number;
  /** wofür diktiert wird, für Screenreader: „Wo hängst du?“ */
  label: string;
  children: ReactNode;
}

export function Dictation({ value, onText, maxLength, label, children }: Props) {
  const [listening, setListening] = useState(false);
  const [note, setNote] = useState("");
  const rec = useRef<Recognition | null>(null);
  const base = useRef("");
  const valueRef = useRef(value);
  valueRef.current = value;
  const wrap = useRef<HTMLDivElement>(null);
  const statusId = useId();

  useEffect(() => {
    void syncPermission();
    return () => rec.current?.abort();
  }, []);

  function field(): HTMLInputElement | HTMLTextAreaElement | null {
    return wrap.current?.querySelector("textarea, input") ?? null;
  }

  function keyboardHint() {
    setNote(KEYBOARD_HINT);
    field()?.focus();
  }

  function stop() {
    rec.current?.stop();
  }

  function start() {
    setNote("");
    const Ctor = recognitionCtor();
    if (!Ctor || denied()) return keyboardHint();
    active?.stop();
    let r: Recognition;
    try {
      r = new Ctor();
    } catch {
      return keyboardHint();
    }
    rec.current = r;
    base.current = valueRef.current;
    r.lang = "de-DE";
    r.interimResults = true;
    // Chrome auf Android wiederholt im Dauerbetrieb Ergebnisse; dort endet die Aufnahme nach einer Pause.
    r.continuous = !isAndroid();
    let started = false;
    let failed = false;
    // Manche Umgebungen starten nie und melden auch keinen Fehler – dann nicht still hängen bleiben.
    const watchdog = window.setTimeout(() => {
      if (!started) {
        failed = true;
        r.abort();
        keyboardHint();
      }
    }, 15000);
    r.onstart = () => {
      started = true;
    };
    r.onresult = (e) => {
      started = true;
      const { final, interim } = transcriptOf(e.results);
      onText(combine(base.current, joinPieces(final, interim), maxLength));
    };
    r.onerror = (e) => {
      failed = true;
      if (remembersDenial(e.error)) setDenied(true);
      const p = problemFor(e.error);
      if (p === "keyboard") keyboardHint();
      if (p === "silence") setNote("Ich habe nichts gehört. Tipp nochmal aufs Mikrofon und sprich los.");
    };
    r.onend = () => {
      window.clearTimeout(watchdog);
      setListening(false);
      if (active === me) active = null;
      if (rec.current === r) rec.current = null;
      if (!failed) {
        // Cursor ans Ende, damit Weitertippen hinten anschließt (nach dem Neuzeichnen mit dem neuen Text)
        window.setTimeout(() => {
          const f = field();
          if (!f) return;
          f.focus();
          const n = f.value.length;
          try {
            f.setSelectionRange(n, n);
          } catch {
            // manche Feldtypen kennen keine Auswahl
          }
        }, 0);
      }
    };
    const me = { stop: () => r.stop() };
    active = me;
    try {
      r.start();
      setListening(true);
    } catch {
      window.clearTimeout(watchdog);
      active = null;
      keyboardHint();
    }
  }

  return (
    <div
      ref={wrap}
      className={listening ? "dictate listening" : "dictate"}
      // Wer selbst tippt oder Escape drückt, beendet das Zuhören, damit nichts überschrieben wird.
      onKeyDownCapture={(e) => {
        if (listening && e.target !== e.currentTarget.querySelector(".mic")) {
          if (e.key === "Escape") e.preventDefault();
          stop();
        }
      }}
    >
      <div className="dictate-field">
      {children}
      <button
        type="button"
        className="mic"
        aria-pressed={listening}
        aria-label={listening ? "Diktieren beenden" : `Diktieren: ${label}`}
        aria-describedby={statusId}
        title={listening ? "Diktieren beenden" : "Diktieren"}
        onClick={() => (listening ? stop() : start())}
      >
        {listening ? (
          <svg viewBox="0 0 24 24" aria-hidden="true" width="22" height="22"><rect x="6" y="6" width="12" height="12" rx="2.5" fill="currentColor" /></svg>
        ) : (
          <svg viewBox="0 0 24 24" aria-hidden="true" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <rect x="9" y="3" width="6" height="11" rx="3" fill="currentColor" />
            <path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21M8.5 21h7" />
          </svg>
        )}
      </button>
      </div>
      <p id={statusId} className="dictate-status small" aria-live="polite">
        {listening ? <span className="listening-label"><span className="rec-dot" aria-hidden="true" />Ich höre zu … <span className="muted">Tipp aufs Quadrat, wenn du fertig bist.</span></span> : note}
      </p>
    </div>
  );
}
