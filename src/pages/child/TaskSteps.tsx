// Aufgaben nacheinander (docs/DECISIONS.md 109 ff., 115 ff.): immer nur die aktuelle Aufgabe, oben der Fortschritt,
// erledigte Aufgaben eingeklappt darüber. „Prüfen“ → sofort Rückmeldung zu genau dieser Aufgabe (routes/task.ts).
// Richtig → Lob und „Weiter“. Falsch → nur eine kurze Meldung und drei Knöpfe: „Tipp bitte“ (ein kurzer Hinweis,
// dann dieselbe Aufgabe nochmal), „Nochmal versuchen“, „Keine Ahnung – zeig mir den Lösungsweg“. Höchstens 3 Versuche
// und 2 Tipps; nach dem 3. falschen Versuch kommt der Lösungsweg automatisch. „Versteh ich nicht“ (ausführliche
// Erklärung) gibt es nur auf Wunsch; danach geht es mit derselben Aufgabe weiter. Keine neuen Aufgaben dazwischen.
// Zwischenstand liegt auf dem Server: nach Neuladen geht es bei der nächsten offenen Aufgabe weiter; das angefangene
// Antwortfeld und der Notizblock bleiben im Gerät, Rechenweg-Fotos werden gleich hochgeladen (DECISIONS 128).
// Nach der letzten Aufgabe: „Noch ein Schwung?“ (höchstens 3 Extra-Schwünge, DECISIONS 125).
import { useEffect, useRef, useState, type FormEvent } from "react";
import { api } from "../../lib/api";
import { prepareImage, prepareJpeg, uploadPhoto } from "../../lib/image";
import { supabase } from "../../lib/supabase";
import { useDraft } from "../../lib/drafts";
import { showsWorkPhoto } from "../../lib/workPhoto";
import { ReadAloud } from "../../components/ReadAloud";
import { AutoTextarea } from "../../components/AutoTextarea";
import { TaskHelp, type Help } from "../../components/TaskHelp";
import { Scratchpad, scratchToJpeg } from "../../components/Scratchpad";
import { hasInk, loadScratch, saveScratch, type ScratchState } from "../../lib/scratch";
import {
  attemptsLeft, HELP_BUTTON, HELP_OPEN_HINT, HELP_PARENTS, OUTCOME_LABEL, praiseFor, RETRY_BUTTON, REVEAL_BUTTON, SCRATCH_BUTTON, SCRATCH_CLOSE,
  SOLUTION_PHOTO_BUTTON, SOLUTION_PHOTO_HINT, STILL_LOST_BUTTON, TASK_CHECK, TASK_EMPTY, TASK_NEXT, TASK_REVEALED_AUTO, TASK_TO_SUMMARY,
  TASK_STILL_OPEN, TASK_WAY, TASKS_NOT_READY, taskProgress, TIP_BUTTON, TIP_LOADING, tipLabel, wrongFor,
  EXTRA_LOADING, EXTRA_NO, EXTRA_YES, extraBooked, extraQuestion, REVEAL_NOTE_LABEL,
} from "../../lib/wording";

type Outcome = "ok" | "tip" | "help" | "revealed";

export interface StepTask {
  idx: number;
  question: string;
  hint: string;
  answer_1: string | null;
  correct_1: boolean | null;
  answer_2: string | null;
  correct_2: boolean | null;
  answer_3: string | null;
  correct_3: boolean | null;
  comment: string | null;
  hint_shown?: boolean;
  tips: string[];
  can_tip: boolean;
  attempts: number;
  revealed: boolean;
  reveal_reason: "button" | "auto" | "parents" | null;
  solution?: string;
  /** ein Satz zum tatsächlichen Fehler, nur mit aufgedecktem Lösungsweg */
  reveal_note?: string | null;
  batch?: number;
  help_status?: Help["status"] | null;
  outcome: Outcome | null;
}

interface Extra {
  rounds: number;
  max: number;
  offer: boolean;
  /** Aura für einen abgeschlossenen Schwung (0 = ohne Aura Farming) */
  stars: number;
}

interface State {
  tasks: StepTask[];
  current: number | null;
  done: boolean;
  extra?: Extra;
}

interface CheckResult extends State {
  idx: number;
  attempt: 1 | 2 | 3;
  attempts_left: number;
  correct: boolean;
  comment: string;
  /** richtig, aber nicht ganz perfekt: kurzer Lernhinweis (DECISIONS 122) */
  note?: string;
  next: "next" | "retry" | "revealed";
  flagged?: boolean;
  repeated?: boolean;
  extra_booked?: number;
}

const helpOpen = (t: StepTask) => t.help_status === "explaining" || t.help_status === "checking";
/** Für das Kind fertig: gelöst oder aufgedeckt, und keine Erklärung mehr offen. */
const finished = (t: StepTask) => t.outcome !== null && !helpOpen(t);
const MAX_ATTEMPTS = 3;

/** Lösungsweg als nummerierte Zeilen (höchstens 6), davor ein Satz zum tatsächlichen Fehler des Kindes. */
function WayLines({ text, note }: { text: string; note?: string | null }) {
  const lines = text.split("\n").map((l) => l.trim()).filter(Boolean).slice(0, 6);
  return (
    <div className="solution-box" data-testid="solution-way">
      {note && <p className="hand reveal-note" data-testid="reveal-note"><strong>{REVEAL_NOTE_LABEL}:</strong> {note}</p>}
      <strong>{TASK_WAY}:</strong>
      <ol className="way">
        {lines.map((l, i) => {
          const result = /^(ergebnis|lösung|antwort)\s*:/i.test(l);
          return <li key={i} className={result ? "way-result" : ""}>{l.replace(/^\d+\.\s+/, "")}</li>;
        })}
      </ol>
    </div>
  );
}

export function TaskSteps(props: {
  sessionId: string;
  subject: string;
  setError: (s: string) => void;
  setBusy: (s: string) => void;
  onFlagged: () => void;
  onDone: () => void;
}) {
  const { sessionId, setError, setBusy } = props;
  const [tasks, setTasks] = useState<StepTask[]>([]);
  const [loading, setLoading] = useState(true);
  // Rückmeldung zur gerade erledigten Aufgabe bleibt stehen, bis „Weiter“ getippt wird
  const [shownIdx, setShownIdx] = useState<number | null>(null);
  const [praise, setPraise] = useState<{ idx: number; text: string; comment: string; note: string } | null>(null);
  // nach einem falschen Versuch: Antwortfeld erst nach „Tipp bitte“ oder „Nochmal versuchen“ wieder zeigen
  const [retryOpen, setRetryOpen] = useState<Set<number>>(new Set());
  const [helps, setHelps] = useState<Record<number, Help>>({});
  const [helpBusy, setHelpBusy] = useState(false);
  const [helpMsg, setHelpMsg] = useState<Record<number, string>>({});
  const [checking, setChecking] = useState(false);
  const [tipBusy, setTipBusy] = useState(false);
  const [tipMsg, setTipMsg] = useState("");
  const [scratchOpen, setScratchOpen] = useState(false);
  const [scratch, setScratch] = useState<ScratchState | null>(null);
  // schon hochgeladener Notizblock-Stand pro Aufgabe und Versuch (kein doppelter Upload bei Wiederholung)
  const uploadedScratch = useRef<Record<string, number>>({});
  // Rechenweg-Fotos pro Aufgabe und Versuch, schon hochgeladen (Vorschau bzw. kurzlebige signierte URL)
  const [photos, setPhotos] = useState<Record<string, string[]>>({});
  const [offer, setOffer] = useState<Extra | null>(null);
  const [booked, setBooked] = useState(0);
  const [moreBusy, setMoreBusy] = useState(false);
  const [praiseCount, setPraiseCount] = useState(0);
  const [wrongCount, setWrongCount] = useState(0);

  async function loadState() {
    const s = await api<State>("task", { action: "state", session_id: sessionId });
    setTasks(s.tasks);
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
        // nach Neuladen an der Frage „Noch ein Schwung?“
        if (s.done && s.extra?.offer) setOffer(s.extra);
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
  // gezeigt wird: die eben erledigte Aufgabe (bis „Weiter“), sonst die erste nicht fertige
  const current = (shownIdx !== null ? sorted.find((t) => t.idx === shownIdx) : null) ?? active;
  const doneList = sorted.filter((t) => finished(t) && t.idx !== current?.idx);
  const allDone = sorted.length > 0 && sorted.every(finished);
  const attempt = (current ? Math.min(MAX_ATTEMPTS, current.attempts + 1) : 1) as 1 | 2 | 3;
  const photoKey = current ? `${current.idx}:${attempt}` : "";
  // angefangene Antwort bleibt im Gerät (auch nach Neuladen), gelöscht nach „Prüfen“
  const [answer, setAnswer] = useDraft(current ? `answer:${sessionId}:${current.idx}` : null);

  // schon hochgeladene Rechenweg-Fotos dieser Aufgabe und dieses Versuchs (nach Neuladen)
  useEffect(() => {
    if (!current || photos[photoKey]) return;
    const key = photoKey;
    (async () => {
      const { data } = await supabase.from("session_photos").select("storage_path")
        .eq("session_id", sessionId).eq("task_idx", current.idx).eq("round", attempt).eq("kind", "solution").order("created_at");
      const paths = ((data ?? []) as { storage_path: string }[]).map((p) => p.storage_path);
      if (!paths.length) return setPhotos((p) => (p[key] ? p : { ...p, [key]: [] }));
      const { data: urls } = await supabase.storage.from("photos").createSignedUrls(paths, 600);
      setPhotos((p) => (p[key]?.length ? p : { ...p, [key]: (urls ?? []).map((u) => u.signedUrl).filter((u): u is string => !!u) }));
    })();
  }, [sessionId, photoKey]); // eslint-disable-line react-hooks/exhaustive-deps

  // Notizblock der aktuellen Aufgabe laden (bleibt im Gerät, auch nach Neuladen und nach einem Tipp)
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

  function openRetry(idx: number) {
    setRetryOpen((r) => new Set(r).add(idx));
    setAnswer("");
    setTipMsg("");
    // Antwortfeld fokussieren, sobald es da ist
    requestAnimationFrame(() => document.getElementById(`a${idx}`)?.focus());
  }

  async function helpCall(idx: number, action: "start" | "again" | "got_it") {
    setError("");
    setHelpBusy(true);
    if (action === "start") setHelps((hs) => (hs[idx] && hs[idx].status !== "parents" ? hs : { ...hs, [idx]: { idx, topic: "", status: "explaining", explanations: [], max: 3 } }));
    try {
      const r = await api<{ help: Help; message?: string; back?: boolean }>("help", { action, session_id: sessionId, idx });
      setHelps((hs) => ({ ...hs, [idx]: r.help }));
      setHelpMsg((m) => ({ ...m, [idx]: action === "got_it" ? "" : r.message ?? "" }));
      const s = await loadState();
      const t = s.tasks.find((x) => x.idx === idx);
      if (action === "got_it") {
        if (r.back && t && t.outcome === null) {
          // zurück zur selben Aufgabe: Antwortfeld gleich bereit
          setShownIdx(null);
          openRetry(idx);
          setTipMsg(r.message ?? "");
        } else {
          next();
        }
      } else if (r.help.status === "parents") {
        setShownIdx(idx); // Lösungsweg zeigen, dann „Weiter“
      }
    } catch (err) {
      setError((err as Error).message);
      if (action === "start") {
        const h = await api<{ helps: Help[] }>("help", { action: "list", session_id: sessionId }).catch(() => ({ helps: [] as Help[] }));
        setHelps(Object.fromEntries(h.helps.map((x) => [x.idx, x])));
      }
    } finally {
      setHelpBusy(false);
    }
  }

  async function showHint(idx: number) {
    setTasks((ts) => ts.map((t) => (t.idx === idx ? { ...t, hint_shown: true } : t)));
    api("task", { action: "hint", session_id: sessionId, idx }).catch(() => undefined);
  }

  async function askTip(idx: number) {
    setError("");
    setTipBusy(true);
    try {
      const r = await api<State & { tip: string | null; message?: string; limit?: boolean }>("task", { action: "tip", session_id: sessionId, idx });
      setTasks(r.tasks);
      openRetry(idx);
      if (r.limit && r.message) setTipMsg(r.message);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setTipBusy(false);
    }
  }

  async function revealWay(idx: number) {
    setError("");
    setBusy("Lösungsweg wird geladen …");
    try {
      const r = await api<State>("task", { action: "reveal", session_id: sessionId, idx });
      setTasks(r.tasks);
      setShownIdx(idx);
      setPraise(null);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy("");
    }
  }

  /** Rechenweg-Fotos gleich hochladen (bleiben so auch nach Neuladen erhalten). */
  async function addPhotos(files: FileList | null) {
    if (!files || !current) return;
    const key = photoKey;
    const idx = current.idx;
    const room = 4 - (photos[key]?.length ?? 0);
    const list = Array.from(files).slice(0, Math.max(0, room));
    for (let i = 0; i < list.length; i++) {
      try {
        setBusy(`Foto ${i + 1} von ${list.length} wird hochgeladen …`);
        const img = await prepareImage(list[i]);
        await uploadPhoto(sessionId, img, "solution", attempt, idx);
        setPhotos((p) => ({ ...p, [key]: [...(p[key] ?? []), img.previewUrl] }));
      } catch (err) {
        setError((err as Error).message || "Ein Foto konnte nicht gelesen werden.");
      }
    }
    setBusy("");
  }

  /** „Ja, her damit!“: neuer Schwung ähnlicher Aufgaben (Aura erst, wenn er ganz bearbeitet ist). */
  async function moreTasks() {
    setError("");
    setMoreBusy(true);
    setBusy(EXTRA_LOADING);
    try {
      const r = await api<State & { flagged?: boolean }>("task", { action: "more", session_id: sessionId });
      if (r.flagged) return props.onFlagged();
      setTasks(r.tasks);
      setOffer(null);
      setBooked(0);
      next();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setMoreBusy(false);
      setBusy("");
    }
  }

  /** „Nein, Schluss für heute“: weiter zur Zusammenfassung. */
  async function noMore() {
    await api("task", { action: "no_more", session_id: sessionId }).catch(() => undefined);
    props.onDone();
  }

  async function check(e: FormEvent) {
    e.preventDefault();
    if (!current || checking) return;
    setError("");
    if (!answer.trim()) return setError(TASK_EMPTY);
    setChecking(true);
    const idx = current.idx;
    try {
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
      setTasks(r.tasks);
      setAnswer("");
      setTipMsg("");
      if (r.extra_booked) setBooked(r.extra_booked);
      if (r.flagged) return props.onFlagged();
      if (r.next === "next") {
        setShownIdx(idx);
        setPraise({ idx, text: praiseFor(praiseCount), comment: r.comment, note: r.note ?? "" });
        setPraiseCount((n) => n + 1);
      } else if (r.next === "revealed") {
        setShownIdx(idx);
        setPraise(null);
      } else {
        // falsch: kurze Meldung und drei Knöpfe, das Antwortfeld kommt erst danach wieder
        setRetryOpen((s) => { const n = new Set(s); n.delete(idx); return n; });
        setWrongCount((n) => n + 1);
      }
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setChecking(false);
      setBusy("");
    }
  }

  /** Zur Zusammenfassung nur, wenn der Server die Aufgaben als erledigt meldet; sonst zur offenen Aufgabe. */
  async function goSummary() {
    setError("");
    try {
      const s = await loadState();
      if (s.done && s.extra?.offer) {
        // „Noch ein Schwung?“ statt gleich zur Zusammenfassung
        next();
        return setOffer(s.extra);
      }
      if (s.done) return props.onDone();
      next();
      setError(s.current ? TASK_STILL_OPEN.replace("{n}", String(s.current)) : TASKS_NOT_READY);
    } catch (err) {
      setError((err as Error).message);
    }
  }

  function next() {
    setShownIdx(null);
    setPraise(null);
    setTipMsg("");
    setScratchOpen(false);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  if (loading) return <div className="page"><p className="muted">Aufgaben werden geladen …</p></div>;
  if (!sorted.length) return <div className="page"><p className="muted">Aufgaben werden erstellt …</p></div>;

  const position = current ? sorted.findIndex((t) => t.idx === current.idx) + 1 : sorted.length;
  const photoList = photos[photoKey] ?? [];
  const help = current ? helps[current.idx] : undefined;
  const explaining = !!current && (helpOpen(current) || help?.status === "explaining" || help?.status === "checking");
  const isLast = !!current && sorted[sorted.length - 1].idx === current.idx;
  const wrongState = !!current && current.outcome === null && current.attempts > 0 && !retryOpen.has(current.idx);
  const nextButton = allDone && (isLast || sorted.filter((t) => !finished(t)).length === 0)
    ? <p><button type="button" className="block" onClick={goSummary}>{TASK_TO_SUMMARY}</button></p>
    : <p><button type="button" className="block" onClick={next}>{TASK_NEXT}</button></p>;

  return (
    <div className="page task-steps">
      <div className="task-progress" aria-label={taskProgress(position, sorted.length)}>
        <div className="row" style={{ justifyContent: "space-between" }}>
          <strong data-testid="task-progress">{allDone && !current ? "Alle Aufgaben geschafft" : taskProgress(position, sorted.length)}</strong>
        </div>
        <ol className="dots" aria-hidden="true">
          {sorted.map((t) => (
            <li key={t.idx} className={finished(t) ? (t.outcome === "ok" ? "ok" : "helped") : t.idx === current?.idx ? "now" : ""} />
          ))}
        </ol>
      </div>

      {doneList.length > 0 && (
        <div className="done-tasks">
          {doneList.map((t) => <DoneTask key={t.idx} t={t} />)}
        </div>
      )}

      {current && (
        <section className="task current-task" data-testid="current-task" data-idx={current.idx} data-attempts={current.attempts}>
          <div className="task-q">{current.idx}. {current.question}</div>
          <ReadAloud text={current.question} label="Aufgabe vorlesen" />

          {/* bisherige Versuche dieser Aufgabe */}
          {[current.answer_1, current.answer_2, current.answer_3].map((a, i) => a !== null && (
            <div key={i} className="small" data-testid="attempt">
              {i + 1}. Versuch: {a} {[current.correct_1, current.correct_2, current.correct_3][i] === true ? "✓" : "✗"}
            </div>
          ))}

          {/* Tipps zu dieser Aufgabe bleiben sichtbar */}
          {current.tips.map((tip, i) => (
            <p key={i} className="tip-box" data-testid="tip"><strong>{tipLabel(i + 1 + (current.hint_shown ? 1 : 0))}:</strong> {tip}</p>
          ))}

          {explaining ? (
            <>
              {current.revealed && current.solution && <WayLines text={current.solution} note={current.reveal_note} />}
              <TaskHelp help={help ?? null} busy={helpBusy} message={helpMsg[current.idx] ?? ""}
                onAgain={() => helpCall(current.idx, "again")} onGotIt={() => helpCall(current.idx, "got_it")} />
              <p className="muted small">{HELP_OPEN_HINT}</p>
            </>
          ) : current.outcome && current.outcome !== "revealed" ? (
            <>
              <div className="task-feedback right" role="status" data-testid="task-feedback" data-correct="true">
                <strong>{praise?.idx === current.idx ? praise.text : `✓ ${OUTCOME_LABEL[current.outcome]}`}</strong>
                {praise?.idx === current.idx && (praise.note
                  ? <div className="hand task-note" data-testid="task-note">{praise.note}</div>
                  : praise.comment && <div className="hand">{praise.comment}</div>)}
              </div>
              {nextButton}
            </>
          ) : current.outcome === "revealed" ? (
            <>
              {current.reveal_reason === "auto" && <p className="hand" role="status" data-testid="revealed-auto">{TASK_REVEALED_AUTO}</p>}
              {current.help_status === "parents" && <p className="hand" role="status">{helpMsg[current.idx] || HELP_PARENTS}</p>}
              {current.solution && <WayLines text={current.solution} note={current.reveal_note} />}
              {nextButton}
              {current.help_status !== "parents" && (
                <button type="button" className="link help-button" disabled={helpBusy} onClick={() => helpCall(current.idx, "start")}>
                  🤔 {STILL_LOST_BUTTON}
                </button>
              )}
            </>
          ) : wrongState ? (
            <>
              <div className="task-feedback wrong" role="status" data-testid="task-feedback" data-correct="false">
                <strong>{wrongFor(wrongCount + current.attempts - 1)}</strong>{" "}
                <span className="small muted">{attemptsLeft(MAX_ATTEMPTS - current.attempts)}</span>
              </div>
              <div className="wrong-actions" data-testid="wrong-actions">
                {current.can_tip && (
                  <button type="button" disabled={tipBusy} onClick={() => askTip(current.idx)}>
                    {tipBusy ? TIP_LOADING : `💡 ${TIP_BUTTON}`}
                  </button>
                )}
                <button type="button" className="secondary" disabled={tipBusy} onClick={() => openRetry(current.idx)}>{RETRY_BUTTON}</button>
                <button type="button" className="secondary" disabled={tipBusy} onClick={() => revealWay(current.idx)}>{REVEAL_BUTTON}</button>
              </div>
              <button type="button" className="link help-button" disabled={helpBusy} onClick={() => helpCall(current.idx, "start")}>🤔 {HELP_BUTTON}</button>
            </>
          ) : (
            <form onSubmit={check}>
              {tipMsg && <p className="hand" role="status">{tipMsg}</p>}
              {current.attempts > 0 && <p className="small"><strong>{attemptsLeft(MAX_ATTEMPTS - current.attempts)}</strong></p>}
              {current.attempts === 0 && current.tips.length === 0 && (current.hint_shown
                ? <p className="tip-box"><strong>{tipLabel(1)}:</strong> {current.hint}</p>
                : <button type="button" className="link" onClick={() => showHint(current.idx)}>Tipp zeigen</button>)}
              {current.attempts > 0 && current.hint_shown && <p className="muted small">{tipLabel(1)}: {current.hint}</p>}
              <label htmlFor={`a${current.idx}`} className="sr-only">Antwort zu Aufgabe {current.idx}</label>
              {/* Antworten bleiben ohne Mikrofon (wie bisher); mitwachsend, Enter prüft */}
              <AutoTextarea id={`a${current.idx}`} submitOnEnter value={answer} placeholder="Deine Antwort"
                onChange={(e) => setAnswer(e.target.value)} maxLength={500} autoComplete="off" />

              <div className="task-tools row">
                <button type="button" className="secondary small-button" aria-expanded={scratchOpen} onClick={() => setScratchOpen(!scratchOpen)}>
                  📝 {scratchOpen ? SCRATCH_CLOSE : SCRATCH_BUTTON}
                </button>
                {showsWorkPhoto(props.subject, current.question) && (
                  <>
                    <input id={`solphoto-${current.idx}`} className="file-input" type="file" accept="image/*" multiple
                      disabled={photoList.length >= 4} onChange={(e) => { addPhotos(e.target.files); e.target.value = ""; }} />
                    <label htmlFor={`solphoto-${current.idx}`} className="button secondary small-button file-button" data-testid="work-photo">📷 {SOLUTION_PHOTO_BUTTON}</label>
                  </>
                )}
              </div>
              {photoList.length > 0 && (
                <>
                  <p className="muted small">{SOLUTION_PHOTO_HINT}</p>
                  <div className="thumbs">
                    {photoList.map((url, i) => (
                      <div className="thumb" key={url}>
                        <img src={url} alt={`Rechenweg ${i + 1}`} data-testid="work-photo-thumb" />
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
              <button type="button" className="link help-button" disabled={helpBusy} onClick={() => helpCall(current.idx, "start")}>🤔 {HELP_BUTTON}</button>
            </form>
          )}
        </section>
      )}

      {!current && allDone && offer && (
        <div className="card extra-offer" data-testid="extra-offer" data-rounds={offer.rounds}>
          {booked > 0 && <p className="earned" data-testid="extra-booked"><span className="marker">{extraBooked(booked)}</span></p>}
          <p><strong>{extraQuestion(offer.stars)}</strong></p>
          <div className="row">
            <button type="button" disabled={moreBusy} onClick={moreTasks}>{moreBusy ? EXTRA_LOADING : EXTRA_YES}</button>
            <button type="button" className="secondary" disabled={moreBusy} onClick={noMore}>{EXTRA_NO}</button>
          </div>
        </div>
      )}
      {!current && allDone && !offer && (
        <>
          {booked > 0 && <p className="earned" data-testid="extra-booked"><span className="marker">{extraBooked(booked)}</span></p>}
          <p><button type="button" className="block" onClick={goSummary}>{TASK_TO_SUMMARY}</button></p>
        </>
      )}
    </div>
  );
}

/** Erledigte Aufgabe, eingeklappt: richtig / mit Tipp / mit Erklärung / Lösung angesehen, aufklappbar. */
function DoneTask({ t }: { t: StepTask }) {
  const o = t.outcome ?? "revealed";
  const mark = o === "ok" ? "✓" : o === "revealed" ? `👀 ${OUTCOME_LABEL.revealed}` : `✓ ${OUTCOME_LABEL[o]}`;
  return (
    <details className="done-task" data-testid="done-task" data-outcome={o}>
      <summary>
        <span className={o === "ok" ? "success" : "muted"}>{mark}</span> {t.idx}. {t.question}
      </summary>
      {[t.answer_1, t.answer_2, t.answer_3].map((a, i) => a !== null && <div key={i} className="small">{i + 1}. Versuch: {a}</div>)}
      {t.tips.map((tip, i) => <div key={i} className="small">Tipp: {tip}</div>)}
      {t.solution && <WayLines text={t.solution} note={t.reveal_note} />}
    </details>
  );
}
