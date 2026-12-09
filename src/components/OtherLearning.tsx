// „Ich hab heute anders gelernt“ (docs/DECISIONS.md 104): Nachhilfe, mit Eltern, für eine Arbeit, Sonstiges.
// Unauffälliger Knopf unter dem Einheiten-Bereich; zählt den Tag als Lerntag (Logik nur auf dem Server).
import { useEffect, useRef, useState, type FormEvent } from "react";
import { api } from "../lib/api";
import { AutoTextarea } from "./AutoTextarea";
import { Dictation } from "./Dictation";
import {
  OTHER_BUTTON, OTHER_CANCEL, OTHER_DAY_LABEL, OTHER_INTRO, OTHER_KIND_CHILD, OTHER_NOTE_LABEL, OTHER_NOTE_PLACEHOLDER,
  OTHER_SUBMIT, OTHER_TITLE, OTHER_TODAY, OTHER_YESTERDAY, auraPlus, otherLine, type OtherKind,
} from "../lib/wording";

export interface OtherEntry { id: string; date: string; kind: OtherKind; note: string }

const KINDS: OtherKind[] = ["tutoring", "parents", "exam", "other"];

interface Props {
  today: string;
  options: { today: boolean; yesterday: boolean };
  entries: OtherEntry[];
  /** nach dem Speichern: Startseite neu laden */
  onSaved: () => void;
  /** Öffnen von außen (Link in der Aura-Farming-Karte); n zählt hoch, damit jeder Klick wirkt */
  request?: { day: "today" | "yesterday"; n: number } | null;
}

export function OtherLearning({ today, options, entries, onSaved, request }: Props) {
  const ref = useRef<HTMLElement>(null);
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState<OtherKind | "">("");
  const [day, setDay] = useState<"today" | "yesterday">(options.today ? "today" : "yesterday");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [done, setDone] = useState("");

  const canLog = options.today || options.yesterday;

  useEffect(() => {
    if (!request) return;
    setOpen(true);
    setDone("");
    setMsg("");
    setDay(request.day === "yesterday" && options.yesterday ? "yesterday" : options.today ? "today" : "yesterday");
    // nach dem Rendern des Formulars hinscrollen
    requestAnimationFrame(() => ref.current?.scrollIntoView({ behavior: "smooth", block: "start" }));
  }, [request?.n]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!kind || busy) return;
    setBusy(true);
    setMsg("");
    try {
      const r = await api<{ ok: boolean; kommentar: string; stars?: { credited?: { other?: number; week_goal?: number } } }>(
        "other_learning", { kind, day, note },
      );
      if (!r.ok) {
        setMsg(r.kommentar);
        return;
      }
      const plus = (r.stars?.credited?.other ?? 0) + (r.stars?.credited?.week_goal ?? 0);
      setDone(plus > 0 ? `${r.kommentar} ${auraPlus(plus)}` : r.kommentar);
      setOpen(false);
      setNote("");
      setKind("");
      onSaved();
    } catch (err) {
      setMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section ref={ref} className="other-learning" aria-label={OTHER_TITLE} data-testid="other-learning">
      {entries.map((x) => (
        <p key={x.id} className="small muted" data-testid="other-entry">
          ✓ {x.date === today ? "Heute" : "Gestern"}: {otherLine(x.kind, x.note)}
        </p>
      ))}
      {done && <p className="success small" role="status">{done}</p>}
      {!open && canLog && (
        <p className="center small">
          <button type="button" className="link" onClick={() => { setOpen(true); setDone(""); setDay(options.today ? "today" : "yesterday"); }}>
            {OTHER_BUTTON}
          </button>
        </p>
      )}
      {open && (
        <form className="card" onSubmit={submit}>
          <h2 className="small-heading">{OTHER_TITLE}</h2>
          <p className="muted small">{OTHER_INTRO}</p>
          <fieldset className="other-kinds">
            <legend className="sr-only">Wie hast du gelernt?</legend>
            {KINDS.map((k) => (
              <label key={k} className="radio">
                <input type="radio" name="other-kind" value={k} checked={kind === k} onChange={() => setKind(k)} />
                {OTHER_KIND_CHILD[k]}
              </label>
            ))}
          </fieldset>
          {options.today && options.yesterday && (
            <fieldset className="other-day">
              <legend className="small">{OTHER_DAY_LABEL}</legend>
              <label className="radio"><input type="radio" name="other-day" checked={day === "today"} onChange={() => setDay("today")} /> {OTHER_TODAY}</label>
              <label className="radio"><input type="radio" name="other-day" checked={day === "yesterday"} onChange={() => setDay("yesterday")} /> {OTHER_YESTERDAY}</label>
            </fieldset>
          )}
          {!options.today && <p className="small">Für <strong>gestern</strong>:</p>}
          <label htmlFor="other-note">{OTHER_NOTE_LABEL}</label>
          <Dictation value={note} onText={setNote} maxLength={300} label={OTHER_NOTE_LABEL}>
            <AutoTextarea id="other-note" value={note} onChange={(e) => setNote(e.target.value)} maxLength={300}
              placeholder={OTHER_NOTE_PLACEHOLDER} required />
          </Dictation>
          {msg && <p className="error" role="alert">{msg}</p>}
          <div className="row" style={{ marginTop: 10 }}>
            <button type="submit" disabled={!kind || !note.trim() || busy}>{busy ? "Speichert …" : OTHER_SUBMIT}</button>
            <button type="button" className="secondary" onClick={() => { setOpen(false); setMsg(""); }}>{OTHER_CANCEL}</button>
          </div>
        </form>
      )}
    </section>
  );
}
