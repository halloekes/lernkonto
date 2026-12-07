// Aufgaben nacheinander (docs/DECISIONS.md 109 ff.): immer nur die aktuelle Aufgabe, oben der Fortschritt,
// erledigte Aufgaben eingeklappt darüber. „Prüfen“ → sofort Rückmeldung zu genau dieser Aufgabe (routes/task.ts).
// Richtig → Lob und „Weiter“. Erster Versuch falsch → Hinweis, zweiter Versuch hier. Zweiter Versuch falsch oder
// „Versteh ich nicht“ → ausführliche Hilfe an dieser Aufgabe, danach Lösung mit kurzem Weg und weiter.
// Zwischenstand liegt auf dem Server: nach Neuladen geht es bei der nächsten offenen Aufgabe weiter.
import { useEffect, useRef, useState, type FormEvent } from "react";
import { api } from "../../lib/api";
import { prepareImage, prepareJpeg, uploadPhoto, type PreparedImage } from "../../lib/image";
import { ReadAloud } from "../../components/ReadAloud";
import { AutoTextarea } from "../../components/AutoTextarea";
import { TaskHelp, type Help } from "../../components/TaskHelp";
import { Scratchpad, scratchToJpeg } from "../../components/Scratchpad";
import { hasInk, loadScratch, saveScratch, type ScratchState } from "../../lib/scratch";
import {
  HELP_BUTTON, HELP_OPEN_HINT, praiseFor, SCRATCH_BUTTON, SCRATCH_CLOSE, SOLUTION_PHOTO_BUTTON, SOLUTION_PHOTO_HINT, TASK_CHECK,
  TASK_DONE_HELP, TASK_EMPTY, TASK_NEXT, TASK_SECOND_TRY, TASK_SOLUTION, TASK_TO_SUMMARY, taskProgress,
} from "../../lib/wording";

export interface StepTask {
  idx: number;
  question: string;
  hint: string;
  answer_1: string | null;
  correct_1: boolean | null;
  comment_1: string | null;
  answer_2: string | null;
  correct_2: boolean | null;
  comment_2: string | null;
  hint_shown?: boolean;
  solution?: string;
  help_status?: Help["status"] | null;
  needs_help?: boolean;
}

interface State {
  tasks: StepTask[];
  current: number | null;
  done: boolean;
}

interface CheckResult extends State {
  idx: number;
  attempt: 1 | 2;
  correct: boolean;
  comment: string;
  next: "next" | "retry" | "help";
  flagged?: boolean;
  repeated?: boolean;
}

const resolved = (t: StepTask) => t.correct_1 === true || t.correct_2 !== null;
/** Für das Kind fertig: erledigt und keine Hilfe mehr offen. */
const finished = (t: StepTask) => resolved(t) && !t.needs_help;
const attemptOf = (t: StepTask): 1 | 2 => (t.correct_1 === null ? 1 : 2);

export function TaskSteps(props: {
  sessionId: string;
  setError: (s: string) => void;
  setBusy: (s: string) => void;
  onFlagged: () => void;
  onDone: () => void;
}) {
  const { sessionId, setError, setBusy } = props;
  const [tasks, setTasks] = useState<StepTask[]>([]);
  const [loading, setLoading] = useState(true);
  // Rückmeldung zur gerade geprüften Aufgabe bleibt stehen, bis „Weiter“ getippt wird
  const [shownIdx, setShownIdx] = useState<number | null>(null);
  const [feedback, setFeedback] = useState<{ idx: number; correct: boolean; comment: string; praise: string } | null>(null);
  const [answer, setAnswer] = useState("");
  const [hints, setHints] = useState<Set<number>>(new Set());
  const [helps, setHelps] = useState<Record<number, Help>>({});
  const [helpBusy, setHelpBusy] = useState<"" | "explain" | "check" | "answer">("");
  const [helpMsg, setHelpMsg] = useState<Record<number, string>>({});
  const [checking, setChecking] = useState(false);
  const [scratchOpen, setScratchOpen] = useState(false);
  const [scratch, setScratch] = useState<ScratchState | null>(null);
  // schon hochgeladener Notizblock-Stand pro Aufgabe und Versuch (kein doppelter Upload bei Wiederholung)
  const uploadedScratch = useRef<Record<string, number>>({});
  const [photos, setPhotos] = useState<Record<string, { img: PreparedImage; uploaded: boolean }[]>>({});
  const [praiseCount, setPraiseCount] = useState(0);
  const startedHelp = useRef<Set<number>>(new Set());

  function applyState(s: State) {
    setTasks(s.tasks);
    setHints((h) => new Set([...h, ...s.tasks.filter((t) => t.hint_shown).map((t) => t.idx)]));
  }

  async function loadState() {
    const s = await api<State>("task", { action: "state", session_id: sessionId });
    applyState(s);
    return s;
  }

  // Aufgaben erzeugen (falls noch nicht da), Zwischenstand und Hilfe-Verläufe laden
  useEffect(() => {
    (async () => {
      try {
        let s = await loadState();
        if (!s.tasks.length) {
          setBusy("Aufgaben werden erstellt …");
          const r = await api<{ tasks: StepTask[]; flagged?: boolean }>("generate_tasks", { session_id: sessionId });
          if (r.flagged) return props.onFlagged();
          s = await loadState();
        }
        const h = await api<{ helps: Help[] }>("help", { action: "list", session_id: sessionId }).catch(() => ({ helps: [] as Help[] }));
        setHelps(Object.fromEntries(h.helps.map((x) => [x.idx, x])));
      } catch (e) {
        setError((e as Error).message);
      } finally {
        setLoading(false);
        setBusy("");
      }
    })();
  }, [sessionId]); // eslint-disable-line react-hooks/exhaustive-deps

  const sorted = [...tasks].sort((a, b) => a.idx - b.idx);
  const active = sorted.find((t) => !finished(t)) ?? null;
  // gezeigt wird: die eben geprüfte Aufgabe (bis „Weiter“), sonst die erste nicht fertige
  const current = (shownIdx !== null ? sorted.find((t) => t.idx === shownIdx) : null) ?? active;
  const doneList = sorted.filter((t) => finished(t) && t.idx !== current?.idx);
  const allDone = sorted.length > 0 && sorted.every(finished);
  const help = current ? helps[current.idx] : undefined;
  const helpRunning = !!help && (help.status === "explaining" || help.status === "checking");
  const attempt = current ? attemptOf(current) : 1;
  const photoKey = current ? `${current.idx}:${attempt}` : "";

  // Notizblock der aktuellen Aufgabe laden (bleibt im Gerät, auch nach Neuladen)
  useEffect(() => {
    if (!current) return;
    const s = loadScratch(sessionId, current.idx);
    setScratch(s);
    setScratchOpen(hasInk(s));
  }, [sessionId, current?.idx]); // eslint-disable-line react-hooks/exhaustive-deps

  function changeScratch(s: ScratchState) {
    setScratch(s);
    if (current) saveScratch(sessionId, current.idx, s);
  }

  async function helpCall(idx: number, action: "start" | "again" | "got_it" | "answer", kind: "explain" | "check" | "answer", a?: string) {
    setError("");
    setHelpBusy(kind);
    try {
      const r = await api<{ help: Help; message?: string }>("help", { action, session_id: sessionId, idx, answer: a });
      setHelps((hs) => ({ ...hs, [idx]: r.help }));
      setHelpMsg((m) => ({ ...m, [idx]: r.message ?? "" }));
      if (r.help.status === "understood" || r.help.status === "parents") {
        await loadState();
        setShownIdx(idx); // Lösung mit kurzem Weg zeigen, dann „Weiter“
        setFeedback(null);
      }
    } catch (err) {
      setError((err as Error).message);
      if (action === "start") startedHelp.current.delete(idx);
    } finally {
      setHelpBusy("");
    }
  }

  // Hilfe steht an (zweiter Versuch falsch, festgesteckt, nach Neuladen): automatisch starten
  useEffect(() => {
    if (!current || helpBusy || !current.needs_help || helps[current.idx]) return;
    if (startedHelp.current.has(current.idx)) return;
    startedHelp.current.add(current.idx);
    helpCall(current.idx, "start", "explain");
  }, [current?.idx, current?.needs_help, helpBusy, helps]); // eslint-disable-line react-hooks/exhaustive-deps

  async function showHint(idx: number) {
    setHints((h) => new Set(h).add(idx));
    api("task", { action: "hint", session_id: sessionId, idx }).catch(() => undefined);
  }

  async function addPhotos(files: FileList | null) {
    if (!files || !current) return;
    const key = photoKey;
    for (const f of Array.from(files).slice(0, 4)) {
      try {
        const img = await prepareImage(f);
        setPhotos((p) => ({ ...p, [key]: [...(p[key] ?? []), { img, uploaded: false }].slice(0, 4) }));
      } catch {
        setError("Ein Foto konnte nicht gelesen werden.");
      }
    }
  }

  async function check(e: FormEvent) {
    e.preventDefault();
    if (!current || checking) return;
    setError("");
    if (!answer.trim()) return setError(TASK_EMPTY);
    setChecking(true);
    const idx = current.idx;
    try {
      // Rechenweg-Fotos (freiwillig) – jedes nur einmal hochladen, auch wenn „Prüfen“ wiederholt wird
      const list = photos[photoKey] ?? [];
      for (let i = 0; i < list.length; i++) {
        if (list[i].uploaded) continue;
        setBusy(`Foto ${i + 1} von ${list.length} wird hochgeladen …`);
        await uploadPhoto(sessionId, list[i].img, "solution", attempt, idx);
        list[i].uploaded = true;
      }
      // Notizblock mitschicken, falls etwas darauf steht und sich seit dem letzten Hochladen etwas geändert hat
      const sKey = `${idx}:${attempt}`;
      if (scratch && hasInk(scratch) && uploadedScratch.current[sKey] !== scratch.version) {
        setBusy("Notizblock wird mitgeschickt …");
        const jpeg = await scratchToJpeg(scratch);
        const img = await prepareJpeg(jpeg, 1000, 0);
        await uploadPhoto(sessionId, img, "scratch", attempt, idx);
        uploadedScratch.current[sKey] = scratch.version;
      }
      setBusy("Wird geprüft …");
      const r = await api<CheckResult>("task", { action: "check", session_id: sessionId, idx, answer: answer.trim() });
      applyState(r);
      setAnswer("");
      if (r.flagged) return props.onFlagged();
      if (r.next === "next") {
        setShownIdx(idx);
        setFeedback({ idx, correct: true, comment: r.comment, praise: praiseFor(praiseCount) });
        setPraiseCount((n) => n + 1);
      } else if (r.next === "retry") {
        setFeedback({ idx, correct: false, comment: r.comment, praise: "" });
      } else {
        setFeedback(null);
      }
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setChecking(false);
      setBusy("");
    }
  }

  function next() {
    setShownIdx(null);
    setFeedback(null);
    setScratchOpen(false);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  if (loading) return <div className="page"><p className="muted">Aufgaben werden geladen …</p></div>;
  if (!sorted.length) return <div className="page"><p className="muted">Aufgaben werden erstellt …</p></div>;

  const position = current ? sorted.findIndex((t) => t.idx === current.idx) + 1 : sorted.length;
  const currentDone = !!current && finished(current);
  const photoList = photos[photoKey] ?? [];

  return (
    <div className="page task-steps">
      <div className="task-progress" aria-label={taskProgress(position, sorted.length)}>
        <div className="row" style={{ justifyContent: "space-between" }}>
          <strong data-testid="task-progress">{allDone && !current ? "Alle Aufgaben geschafft" : taskProgress(position, sorted.length)}</strong>
        </div>
        <ol className="dots" aria-hidden="true">
          {sorted.map((t) => (
            <li key={t.idx} className={finished(t) ? (t.correct_1 === true || (t.correct_2 === true && !t.help_status) ? "ok" : "helped") : t.idx === current?.idx ? "now" : ""} />
          ))}
        </ol>
      </div>

      {doneList.length > 0 && (
        <div className="done-tasks">
          {doneList.map((t) => <DoneTask key={t.idx} t={t} />)}
        </div>
      )}

      {current && (
        <section className="task current-task" data-testid="current-task" data-idx={current.idx}>
          <div className="task-q">{current.idx}. {current.question}</div>
          <ReadAloud text={current.question} label="Aufgabe vorlesen" />

          {/* bisherige Versuche dieser Aufgabe */}
          {current.answer_1 && <div className="small">Deine Antwort: {current.answer_1} {current.correct_1 === true ? "✓" : ""}</div>}
          {current.comment_1 && current.correct_1 === false && !feedback && <div className="hand">{current.comment_1}</div>}
          {current.answer_2 && <div className="small">Zweiter Versuch: {current.answer_2} {current.correct_2 === true ? "✓" : ""}</div>}

          {feedback && feedback.idx === current.idx && (
            <div className={`task-feedback ${feedback.correct ? "right" : "wrong"}`} role="status" data-testid="task-feedback">
              {feedback.correct ? <strong>{feedback.praise}</strong> : null}
              {feedback.comment && <div className="hand">{feedback.comment}</div>}
            </div>
          )}

          {currentDone ? (
            <>
              {current.help_status && helpMsg[current.idx] && <p className="hand">{helpMsg[current.idx]}</p>}
              {current.solution && <div className="solution-box"><strong>{TASK_SOLUTION}:</strong> {current.solution}</div>}
              {allDone && sorted[sorted.length - 1].idx === current.idx
                ? <p><button type="button" className="block" onClick={props.onDone}>{TASK_TO_SUMMARY}</button></p>
                : <p><button type="button" className="block" onClick={next}>{TASK_NEXT}</button></p>}
            </>
          ) : current.needs_help || helps[current.idx] ? (
            <TaskHelp
              help={helps[current.idx] ?? null}
              busy={helpBusy}
              message={helpMsg[current.idx] ?? ""}
              onAgain={() => helpCall(current.idx, "again", "explain")}
              onGotIt={() => helpCall(current.idx, "got_it", "check")}
              onAnswer={(a) => helpCall(current.idx, "answer", "answer", a)}
            />
          ) : (
            <form onSubmit={check}>
              {attempt === 2 && <p className="small"><strong>{TASK_SECOND_TRY}</strong></p>}
              {attempt === 1 && (hints.has(current.idx)
                ? <p className="muted small">Tipp: {current.hint}</p>
                : <button type="button" className="link" onClick={() => showHint(current.idx)}>Tipp zeigen</button>)}
              <label htmlFor={`a${current.idx}`} className="sr-only">Antwort zu Aufgabe {current.idx}</label>
              {/* Antworten bleiben ohne Mikrofon (wie bisher); mitwachsend, Enter prüft */}
              <AutoTextarea id={`a${current.idx}`} submitOnEnter value={answer} placeholder="Deine Antwort"
                onChange={(e) => setAnswer(e.target.value)} maxLength={500} autoComplete="off" />

              <div className="task-tools row">
                <button type="button" className="secondary small-button" aria-expanded={scratchOpen} onClick={() => setScratchOpen(!scratchOpen)}>
                  📝 {scratchOpen ? SCRATCH_CLOSE : SCRATCH_BUTTON}
                </button>
                <input id={`solphoto-${current.idx}`} className="file-input" type="file" accept="image/*" multiple
                  disabled={photoList.length >= 4} onChange={(e) => { addPhotos(e.target.files); e.target.value = ""; }} />
                <label htmlFor={`solphoto-${current.idx}`} className="button secondary small-button file-button">📷 {SOLUTION_PHOTO_BUTTON}</label>
              </div>
              {photoList.length > 0 && (
                <>
                  <p className="muted small">{SOLUTION_PHOTO_HINT}</p>
                  <div className="thumbs">
                    {photoList.map((p, i) => (
                      <div className="thumb" key={p.img.previewUrl}>
                        <img src={p.img.previewUrl} alt={`Rechenweg ${i + 1}`} />
                        {!p.uploaded && (
                          <button type="button" className="remove" aria-label="Foto entfernen"
                            onClick={() => setPhotos((ps) => ({ ...ps, [photoKey]: (ps[photoKey] ?? []).filter((_, j) => j !== i) }))}>×</button>
                        )}
                      </div>
                    ))}
                  </div>
                </>
              )}
              {scratchOpen && scratch && (
                <Scratchpad idx={current.idx} value={scratch} onChange={changeScratch} onClose={() => setScratchOpen(false)} />
              )}

              <p className="row" style={{ marginTop: 12 }}>
                <button type="submit" className="block" disabled={checking || !answer.trim()}>{checking ? "Wird geprüft …" : TASK_CHECK}</button>
              </p>
              <button type="button" className="link help-button" disabled={!!helpBusy}
                onClick={() => { startedHelp.current.add(current.idx); helpCall(current.idx, "start", "explain"); }}>🤔 {HELP_BUTTON}</button>
            </form>
          )}
          {helpRunning && <p className="muted small">{HELP_OPEN_HINT}</p>}
        </section>
      )}

      {!current && allDone && (
        <p><button type="button" className="block" onClick={props.onDone}>{TASK_TO_SUMMARY}</button></p>
      )}
    </div>
  );
}

/** Erledigte Aufgabe, eingeklappt: Haken oder „mit Hilfe“, aufklappbar mit Antworten und Lösung. */
function DoneTask({ t }: { t: StepTask }) {
  // ohne Hilfe geschafft (gleich richtig oder im zweiten Versuch) → Haken, sonst „mit Hilfe“
  const first = t.correct_1 === true || (t.correct_2 === true && !t.help_status);
  return (
    <details className="done-task" data-testid="done-task">
      <summary>
        <span className={first ? "success" : "muted"}>{first ? "✓" : `💬 ${TASK_DONE_HELP}`}</span> {t.idx}. {t.question}
      </summary>
      {t.answer_1 && <div className="small">Deine Antwort: {t.answer_1}</div>}
      {t.answer_2 && <div className="small">Zweiter Versuch: {t.answer_2}</div>}
      {t.solution && <div className="small"><strong>{TASK_SOLUTION}:</strong> {t.solution}</div>}
    </details>
  );
}
