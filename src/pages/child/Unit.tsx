// Lerneinheit (SPEC 5.2): Stoff → Erklärung → Aufgaben → Zusammenfassung → Gutschrift.
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { useNavigate, useParams, useSearchParams } from "react-router-dom";
import { api, streamExplain } from "../../lib/api";
import { dayWord } from "../../lib/format";
import { prepareImage, uploadPhoto, type PreparedImage } from "../../lib/image";
import { supabase, type Profile } from "../../lib/supabase";
import { ReadAloud } from "../../components/ReadAloud";
import { Dictation } from "../../components/Dictation";
import { GoalPath, LevelBar, StickerShelf, WeekStrip } from "../../components/ProgressBits";
import { Confetti } from "../../components/Confetti";
import { TeamCard } from "../../components/TeamCard";
import { callName, newStickers, type Progress, type Stars } from "../../lib/progress";
import { SORGE_TEXT } from "../../lib/care";
import { auraBadge, auraPlus, HELP_BUTTON, HELP_OPEN_HINT } from "../../lib/wording";
import { TaskHelp, type Help } from "../../components/TaskHelp";
import { AutoTextarea } from "../../components/AutoTextarea";

type Step = "stoff" | "erklaerung" | "aufgaben" | "zusammenfassung" | "fertig" | "sorge" | "beendet";

interface SessionRow {
  id: string;
  subject: string;
  status: "started" | "tasks_done" | "completed" | "abandoned";
  follow_ups: number;
  flagged: boolean;
  mode: string;
}

interface Msg {
  role: "user" | "assistant";
  content: string;
}

interface Task {
  idx: number;
  question: string;
  hint: string;
  answer_1: string | null;
  correct_1: boolean | null;
  comment_1: string | null;
  answer_2: string | null;
  correct_2: boolean | null;
  comment_2: string | null;
  solution?: string;
}

interface CompleteResult {
  ok: boolean;
  kommentar: string;
  already_booked_today?: boolean;
  stars?: Stars;
  blitz_available?: boolean;
  team?: { units: number; of: number; reward: string | null; reached: boolean; reached_now: boolean };
  streak?: number;
  nickname?: string | null;
  progress?: Progress | null;
}

const MAX_FOLLOW_UPS = 5;
// Keine sichtbare Grenze; technische Obergrenze wie auf dem Server (upload_url.ts)
const MAX_PHOTOS = 20;

const STEP_LABELS: [Step, string][] = [
  ["stoff", "Stoff"],
  ["erklaerung", "Erklärung"],
  ["aufgaben", "Aufgaben"],
  ["zusammenfassung", "Zusammenfassung"],
];

export default function Unit({ profile }: { profile: Profile }) {
  const { id } = useParams();
  const [params] = useSearchParams();
  const navigate = useNavigate();

  const [step, setStep] = useState<Step>(id ? ("loading" as Step) : "stoff");
  const [session, setSession] = useState<SessionRow | null>(null);
  const [messages, setMessages] = useState<Msg[]>([]);
  const [streaming, setStreaming] = useState(false);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [photoSubjects, setPhotoSubjects] = useState<string[]>([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");
  const [result, setResult] = useState<CompleteResult | null>(null);
  const celebrateName = callName(result?.nickname, profile.display_name);
  // heute etwas Neues geschafft: erster Lerntag des Tages oder neu gebuchte Sterne
  const fresh = !!result && (!result.already_booked_today || Object.keys(result.stars?.credited ?? {}).length > 0);
  // neue Sticker einmal pro Gerät feiern (nur Komfort, localStorage)
  const [freshStickers, setFreshStickers] = useState<string[]>([]);
  useEffect(() => {
    if (!result?.progress) return;
    setFreshStickers(newStickers(result.progress.stickers.filter((s) => s.earned).map((s) => s.id), `stickers:${profile.id}`));
  }, [result, profile.id]);
  const startedExplain = useRef(false);

  // Einstellungen: in welchen Fächern ist ein Foto vom Rechenweg Pflicht?
  useEffect(() => {
    supabase.from("family_settings").select("photo_required_subjects").maybeSingle()
      .then(({ data }) => setPhotoSubjects((data?.photo_required_subjects as string[]) ?? []));
  }, []);

  const runExplain = useCallback(async (sessionId: string, question?: string) => {
    setError("");
    setStreaming(true);
    if (question) setMessages((m) => [...m, { role: "user", content: question }, { role: "assistant", content: "" }]);
    else setMessages([{ role: "assistant", content: "" }]);
    try {
      const final = await streamExplain({ session_id: sessionId, question }, (t) => {
        setMessages((m) => {
          const copy = [...m];
          const last = copy[copy.length - 1];
          copy[copy.length - 1] = { ...last, content: last.content + t };
          return copy;
        });
      });
      if (question) setSession((s) => (s ? { ...s, follow_ups: s.follow_ups + 1 } : s));
      if (final.flagged) setStep("sorge");
    } catch (e) {
      setError((e as Error).message);
      // leere Antwortblase wieder entfernen
      setMessages((m) => (m.length && !m[m.length - 1].content ? m.slice(0, question ? -2 : -1) : m));
    } finally {
      setStreaming(false);
    }
  }, []);

  // Bestehende Einheit laden und an der richtigen Stelle weitermachen
  useEffect(() => {
    if (!id) return;
    (async () => {
      const { data: s } = await supabase.from("sessions").select("id, subject, status, follow_ups, flagged, mode").eq("id", id).maybeSingle();
      if (!s) {
        setError("Diese Einheit gibt es nicht.");
        setStep("beendet");
        return;
      }
      setSession(s as SessionRow);
      if (s.status === "abandoned") return setStep("beendet");
      const [{ data: msgs }, { data: t }] = await Promise.all([
        supabase.from("session_messages").select("role, content").eq("session_id", id).order("created_at"),
        supabase.from("session_tasks_public").select("*").eq("session_id", id).order("idx"),
      ]);
      const m = (msgs ?? []) as Msg[];
      // Der erste Nutzer-Eintrag ist die technische Einleitung – nur Nachfragen anzeigen
      setMessages(m.filter((x, i) => !(i === 0 && x.role === "user")).map((x) => ({ ...x, content: x.content.replace(/^Nachfrage: <kind>|<\/kind>$/g, "") })));
      setTasks((t ?? []) as Task[]);
      if (s.status === "completed") return setStep("fertig");
      if (s.status === "tasks_done") return setStep("zusammenfassung");
      if ((t ?? []).length) return setStep("aufgaben");
      if (m.length) return setStep(s.flagged ? "sorge" : "erklaerung");
      setStep("erklaerung");
      if (!startedExplain.current) {
        startedExplain.current = true;
        runExplain(id);
      }
    })();
  }, [id, runExplain]);

  async function abandon() {
    if (!session) return navigate("/");
    if (!window.confirm("Einheit wirklich abbrechen? Deine Fotos und Texte bleiben gespeichert.")) return;
    await api("session", { action: "abandon", session_id: session.id }).catch(() => undefined);
    navigate("/");
  }

  const needsPhoto = session ? photoSubjects.some((x) => x.toLowerCase() === session.subject.toLowerCase()) : false;
  const stepIndex = STEP_LABELS.findIndex(([s]) => s === step);

  return (
    <main className="wrap">
      <div className="topbar">
        <h1>{session?.subject ?? params.get("fach") ?? "Lerneinheit"}</h1>
        {step !== "fertig" && step !== "beendet" ? (
          <button className="link" onClick={abandon}>Abbrechen</button>
        ) : (
          <button className="link" onClick={() => navigate("/")}>Zur Startseite</button>
        )}
      </div>

      {stepIndex >= 0 && (
        <ol className="steps" aria-label="Fortschritt">
          {STEP_LABELS.map(([s, label], i) => (
            <li key={s} aria-current={s === step ? "step" : undefined} className={i < stepIndex ? "done" : ""}>{label}</li>
          ))}
        </ol>
      )}

      {error && <p className="error" role="alert">{error}</p>}
      {busy && <p className="muted" aria-live="polite">{busy}</p>}

      {step === "stoff" && (
        <StoffStep
          initialSubject={params.get("fach") ?? ""}
          examEventId={params.get("arbeit")}
          initialTopics={params.get("themen") ?? ""}
          initialNotes={params.get("unterricht") ?? ""}
          onStarted={(sid) => navigate(`/einheit/${sid}`, { replace: true })}
          setError={setError}
        />
      )}

      {step === "erklaerung" && session && (
        <ExplainStep
          messages={messages}
          streaming={streaming}
          followUpsLeft={MAX_FOLLOW_UPS - session.follow_ups}
          onAsk={(q) => runExplain(session.id, q)}
          onRetry={() => runExplain(session.id)}
          onNext={() => setStep("aufgaben")}
        />
      )}

      {step === "aufgaben" && session && (
        <TasksStep
          sessionId={session.id}
          tasks={tasks}
          setTasks={setTasks}
          needsPhoto={needsPhoto}
          setError={setError}
          setBusy={setBusy}
          onFlagged={() => setStep("sorge")}
          onDone={() => setStep("zusammenfassung")}
        />
      )}

      {step === "zusammenfassung" && session && (
        <SummaryStep
          sessionId={session.id}
          setError={setError}
          onDone={(r) => {
            setResult(r);
            setStep("fertig");
          }}
        />
      )}

      {step === "fertig" && (
        <div className="page celebrate">
          {result && (fresh || result.team?.reached_now) && <Confetti />}
          <h2>Geschafft{celebrateName ? `, ${celebrateName}` : ""}! 🎉</h2>
          {result ? (
            <>
              {result.kommentar && <p className="hand">{result.kommentar}</p>}
              {result.stars?.credited && Object.keys(result.stars.credited).length > 0 && (
                <p className="earned">
                  <span className="marker">{auraPlus(result.stars.credited.unit ?? 0)}</span>
                  {result.stars.credited.exam_bonus && <> und Prüfungsbonus <span className="marker">{auraPlus(result.stars.credited.exam_bonus)}</span></>}
                  {result.stars.credited.week_goal && <> und Wochenziel geschafft <span className="marker">{auraPlus(result.stars.credited.week_goal)}</span> 🏁</>}
                </p>
              )}
              {result.stars ? null : result.already_booked_today
                  ? <p>Heute hattest du schon eine Einheit geschafft – stark, dass du noch mehr geübt hast. Das zählt für deine Stufe!</p>
                  : <p className="earned"><span className="marker">Lerntag geschafft ✓</span></p>}
              <p className="stats">
                {result.stars && <span>Aura-Stand: <strong>{auraBadge(result.stars.balance)}</strong></span>}
                <span>Serie: <strong>🔥 {result.streak ?? 0} {dayWord(result.streak ?? 0)}</strong></span>
              </p>
              {result.progress && (
                <>
                  <WeekStrip week={result.progress.week} />
                  {freshStickers.length > 0 && (
                    <div className="new-sticker" role="status">
                      <p style={{ margin: "0 0 6px" }}><strong>Neuer Sticker!</strong></p>
                      <StickerShelf stickers={result.progress.stickers.filter((s) => freshStickers.includes(s.id))} fresh={freshStickers} />
                    </div>
                  )}
                  <LevelBar level={result.progress.level} />
                  {fresh && result.progress.goals.map((g) => <GoalPath key={g.kind} goal={g} doneToday />)}
                </>
              )}
              <p className="tomorrow">
                {result.already_booked_today
                  ? "Bis morgen! 👋"
                  : `Komm morgen wieder – dann hast du ${(result.streak ?? 0) + 1} ${dayWord((result.streak ?? 0) + 1)} am Stück. 🔥`}
              </p>
            </>
          ) : (
            <p>Diese Einheit ist abgeschlossen.</p>
          )}
          {result?.team && <TeamCard team={result.team} justReached={result.team.reached_now} />}
          {result?.blitz_available && (
            <p className="blitz-offer card" style={{ margin: "12px 0" }}>
              <strong>⚡ Blitzrunde?</strong> 5 schnelle Fragen aus deinen alten Aufgaben.<br />
              <button className="secondary" style={{ marginTop: 8 }} onClick={() => navigate("/blitz")}>Blitzrunde starten</button>
            </p>
          )}
          <button className="block" onClick={() => navigate("/")}>Zur Startseite</button>
        </div>
      )}

      {step === "sorge" && (
        <div className="notice" role="status">
          <p>{SORGE_TEXT}</p>
          <button className="secondary" onClick={() => navigate("/")}>Zur Startseite</button>
        </div>
      )}

      {step === "beendet" && (
        <div className="page">
          <p>Diese Einheit ist beendet. Starte einfach eine neue.</p>
          <button onClick={() => navigate("/")}>Zur Startseite</button>
        </div>
      )}

      {(step as string) === "loading" && <p className="muted">Lädt …</p>}
      <span className="sr-only">{profile.display_name}</span>
    </main>
  );
}

// ---------------------------------------------------------------- Schritt 1: Stoff

function StoffStep({ initialSubject, examEventId, initialTopics, initialNotes, onStarted, setError }: {
  initialSubject: string;
  examEventId: string | null;
  initialTopics: string;
  initialNotes: string;
  onStarted: (id: string) => void;
  setError: (s: string) => void;
}) {
  const [subject, setSubject] = useState(initialSubject);
  const [struggle, setStruggle] = useState("");
  const [notes, setNotes] = useState(initialNotes);
  const [exam, setExam] = useState(!!examEventId);
  const [topics, setTopics] = useState(initialTopics);
  const [photos, setPhotos] = useState<PreparedImage[]>([]);
  const [busy, setBusy] = useState("");

  async function addPhotos(files: FileList | null) {
    if (!files) return;
    setError("");
    const room = MAX_PHOTOS - photos.length;
    const list = Array.from(files).slice(0, room);
    setBusy("Fotos werden vorbereitet …");
    try {
      const prepared: PreparedImage[] = [];
      for (const f of list) prepared.push(await prepareImage(f));
      setPhotos((p) => [...p, ...prepared]);
    } catch {
      setError("Ein Foto konnte nicht gelesen werden. Probier ein anderes.");
    } finally {
      setBusy("");
    }
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError("");
    // Im Prüfungsmodus sind neue Fotos optional: die KI nutzt dann die Fotos früherer Einheiten (SPEC 5.2b)
    if (!photos.length && !exam) return setError("Mach mindestens ein Foto vom Stoff (Heft, Buch oder Tafel).");
    try {
      setBusy("Einheit wird angelegt …");
      const { session } = await api<{ session: { id: string } }>("session", {
        action: "start",
        subject,
        struggle,
        notes,
        mode: exam ? "exam_prep" : "daily",
        topics: exam ? topics : "",
        exam_event_id: exam && examEventId ? examEventId : undefined,
      });
      for (let i = 0; i < photos.length; i++) {
        setBusy(`Foto ${i + 1} von ${photos.length} wird hochgeladen …`);
        await uploadPhoto(session.id, photos[i], "material");
      }
      setBusy("");
      onStarted(session.id);
    } catch (err) {
      setBusy("");
      setError((err as Error).message);
    }
  }

  return (
    <form className="page" onSubmit={submit}>
      <h2>Worum geht’s heute?</h2>
      <label htmlFor="subject">Fach</label>
      <input id="subject" type="text" value={subject} onChange={(e) => setSubject(e.target.value)} required maxLength={60} />

      <label htmlFor="struggle">Wo hängst du? <span className="hint-label">(Pflicht)</span></label>
      <Dictation value={struggle} onText={setStruggle} maxLength={1000} label="Wo hängst du?">
        <AutoTextarea rows={3} id="struggle" value={struggle} onChange={(e) => setStruggle(e.target.value)} required minLength={3} maxLength={1000}
          placeholder="Zum Beispiel: Ich verstehe nicht, warum man hier … / Ich weiß nicht, wann man … nimmt." />
      </Dictation>

      <label htmlFor="notes">Worum ging es im Unterricht? <span className="hint-label">(optional)</span></label>
      <Dictation value={notes} onText={setNotes} maxLength={1000} label="Worum ging es im Unterricht?">
        <AutoTextarea rows={3} id="notes" value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={1000} />
      </Dictation>

      <label className="row" style={{ fontWeight: 400 }}>
        <input type="checkbox" checked={exam} onChange={(e) => setExam(e.target.checked)} /> Ich übe für eine Klassenarbeit
      </label>
      {exam && (
        <>
          <label htmlFor="topics">Welche Themen kommen dran?</label>
          <Dictation value={topics} onText={setTopics} maxLength={1000} label="Welche Themen kommen dran?">
            <AutoTextarea rows={3} id="topics" value={topics} onChange={(e) => setTopics(e.target.value)} maxLength={1000} />
          </Dictation>
          <p className="muted small">Die KI schaut sich auch an, woran du in diesem Fach in den letzten Wochen gearbeitet hast, und übt genau die Stellen, an denen du gehangen hast.</p>
        </>
      )}

      <div style={{ fontWeight: 700, margin: "12px 0 4px" }}>Fotos vom Stoff <span className="hint-label">({exam ? "optional" : "mindestens 1"}: Heft, Buch oder Tafel – so viele du brauchst)</span></div>
      <input id="photos" className="file-input" type="file" accept="image/*" multiple disabled={photos.length >= MAX_PHOTOS || !!busy}
        onChange={(e) => { addPhotos(e.target.files); e.target.value = ""; }} />
      <label htmlFor="photos" className="button secondary file-button">📷 {photos.length ? "Noch ein Foto" : "Foto aufnehmen oder auswählen"}</label>
      <div className="thumbs">
        {photos.map((p, i) => (
          <div className="thumb" key={p.previewUrl}>
            <img src={p.previewUrl} alt={`Foto ${i + 1}`} />
            <button type="button" className="remove" aria-label={`Foto ${i + 1} entfernen`}
              onClick={() => setPhotos((ps) => ps.filter((_, j) => j !== i))}>×</button>
          </div>
        ))}
      </div>
      <p className="muted small">Fotos werden verkleinert und ohne Standortdaten gespeichert. Nur du und deine Eltern können sie sehen.</p>

      {busy && <p className="muted" aria-live="polite">{busy}</p>}
      <p><button type="submit" className="block" disabled={!!busy}>Erklär’s mir</button></p>
    </form>
  );
}

// ---------------------------------------------------------------- Schritt 2: Erklärung

function ExplainStep(props: {
  messages: Msg[];
  streaming: boolean;
  followUpsLeft: number;
  onAsk: (q: string) => void;
  onRetry: () => void;
  onNext: () => void;
}) {
  const [q, setQ] = useState("");
  const { messages, streaming } = props;
  const hasExplanation = messages.some((m) => m.role === "assistant" && m.content);

  return (
    <div className="page" aria-live="polite" aria-busy={streaming}>
      <h2>Erklärung <span className="hint-label small">(von der KI)</span></h2>
      {messages.map((m, i) =>
        m.role === "user" ? (
          <p key={i} className="question-bubble">Deine Frage: {m.content}</p>
        ) : (
          <div key={i}>
            <div className={`explanation${streaming && i === messages.length - 1 ? " typing" : ""}`}>{m.content}</div>
            {!(streaming && i === messages.length - 1) && <p style={{ margin: "6px 0 12px" }}><ReadAloud text={m.content} /></p>}
          </div>
        )
      )}
      {!streaming && !hasExplanation && (
        <p><button onClick={props.onRetry}>Erklärung laden</button></p>
      )}
      {!streaming && hasExplanation && (
        <>
          {props.followUpsLeft > 0 ? (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (q.trim()) {
                  props.onAsk(q.trim());
                  setQ("");
                }
              }}
            >
              <label htmlFor="followup">Noch eine Frage? <span className="hint-label">(noch {props.followUpsLeft})</span></label>
              <div className="row">
                <Dictation value={q} onText={setQ} maxLength={800} label="Noch eine Frage?">
                  <AutoTextarea id="followup" submitOnEnter value={q} onChange={(e) => setQ(e.target.value)} maxLength={800} />
                </Dictation>
                <button type="submit" className="secondary" disabled={!q.trim()}>Fragen</button>
              </div>
            </form>
          ) : (
            <p className="muted small">Alle Nachfragen verbraucht – jetzt helfen die Aufgaben am meisten.</p>
          )}
          <p><button className="block" onClick={props.onNext}>Ich probier die Aufgaben</button></p>
        </>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- Schritt 3: Aufgaben

function TasksStep(props: {
  sessionId: string;
  tasks: Task[];
  setTasks: (t: Task[]) => void;
  needsPhoto: boolean;
  setError: (s: string) => void;
  setBusy: (s: string) => void;
  onFlagged: () => void;
  onDone: () => void;
}) {
  const { tasks, sessionId } = props;
  const [answers, setAnswers] = useState<Record<number, string>>({});
  const [hints, setHints] = useState<Set<number>>(new Set());
  const [photos, setPhotos] = useState<PreparedImage[]>([]);
  const [loading, setLoading] = useState(false);
  const [finished, setFinished] = useState(false);
  // Ausführliche Hilfe: Verlauf pro Aufgabe, Aufgaben, für die Hilfe ansteht, laufende Anfrage
  const [helps, setHelps] = useState<Record<number, Help>>({});
  const [helpQueue, setHelpQueue] = useState<number[]>([]);
  const [helpBusy, setHelpBusy] = useState<{ idx: number; kind: "" | "explain" | "check" | "answer" }>({ idx: 0, kind: "" });
  const [helpMsg, setHelpMsg] = useState<Record<number, string>>({});

  const helpOpen = (idx: number) => {
    const h = helps[idx];
    return (!!h && (h.status === "explaining" || h.status === "checking")) || (helpQueue.includes(idx) && !h);
  };
  const anyHelpOpen = tasks.some((t) => helpOpen(t.idx));
  const round: 1 | 2 = tasks.length && tasks.every((t) => t.correct_1 !== null) ? 2 : 1;
  const due = (round === 1 ? tasks.filter((t) => t.correct_1 === null) : tasks.filter((t) => t.correct_1 === false && t.correct_2 === null))
    .filter((t) => !helps[t.idx] && !helpQueue.includes(t.idx));
  const allDone = tasks.length > 0 && tasks.every(isResolved);

  useEffect(() => {
    if (tasks.length) return;
    setLoading(true);
    props.setBusy("Aufgaben werden erstellt …");
    api<{ tasks: Task[]; flagged?: boolean }>("generate_tasks", { session_id: sessionId })
      .then((r) => {
        if (r.flagged) props.onFlagged();
        else props.setTasks(r.tasks);
      })
      .catch((e) => props.setError(e.message))
      .finally(() => {
        setLoading(false);
        props.setBusy("");
      });
  }, [sessionId]); // eslint-disable-line react-hooks/exhaustive-deps

  // vorhandene Hilfe-Verläufe laden (z. B. nach Neuladen)
  useEffect(() => {
    api<{ helps: Help[] }>("help", { action: "list", session_id: sessionId })
      .then((r) => setHelps(Object.fromEntries(r.helps.map((h) => [h.idx, h]))))
      .catch(() => undefined);
  }, [sessionId]);

  async function reloadTasks() {
    const { data } = await supabase.from("session_tasks_public").select("*").eq("session_id", sessionId).order("idx");
    if (data) props.setTasks((data as Task[]).map((x) => ({ ...tasks.find((t) => t.idx === x.idx), ...x })));
  }

  async function helpCall(idx: number, action: "start" | "again" | "got_it" | "answer", kind: "explain" | "check" | "answer", answer?: string) {
    props.setError("");
    setHelpBusy({ idx, kind });
    try {
      const r = await api<{ help: Help; outcome?: string; message?: string }>("help", { action, session_id: sessionId, idx, answer });
      setHelps((hs) => ({ ...hs, [idx]: r.help }));
      setHelpMsg((m) => ({ ...m, [idx]: r.message ?? "" }));
      setHelpQueue((q) => q.filter((i) => i !== idx));
      if (r.help.status === "understood" || r.help.status === "parents") await reloadTasks();
    } catch (err) {
      props.setError((err as Error).message);
      if (action === "start") setHelpQueue((q) => q.filter((i) => i !== idx));
    } finally {
      setHelpBusy({ idx: 0, kind: "" });
    }
  }

  // Hilfe, die ansteht (festgesteckt oder zweimal falsch), nacheinander starten
  const nextQueued = helpQueue.find((i) => !helps[i]);
  useEffect(() => {
    if (nextQueued === undefined || helpBusy.kind) return;
    if (tasks.some((t) => helps[t.idx] && (helps[t.idx].status === "explaining" || helps[t.idx].status === "checking"))) return;
    helpCall(nextQueued, "start", "explain");
  }, [nextQueued, helpBusy.kind, helps]); // eslint-disable-line react-hooks/exhaustive-deps

  async function addPhotos(files: FileList | null) {
    if (!files) return;
    const list = Array.from(files).slice(0, 4 - photos.length);
    for (const f of list) {
      try {
        const p = await prepareImage(f);
        setPhotos((ps) => [...ps, p]);
      } catch {
        props.setError("Ein Foto konnte nicht gelesen werden.");
      }
    }
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    props.setError("");
    if (anyHelpOpen) return props.setError(HELP_OPEN_HINT);
    if (due.some((t) => !answers[t.idx]?.trim())) return props.setError("Bitte beantworte jede Aufgabe – auch ein Versuch zählt. Wenn du nicht weiterkommst, tipp auf „Versteh ich nicht“.");
    if (props.needsPhoto && !photos.length && due.length) return props.setError("Lade ein Foto von deinem Rechenweg hoch.");
    try {
      for (let i = 0; i < photos.length; i++) {
        props.setBusy(`Foto ${i + 1} von ${photos.length} wird hochgeladen …`);
        await uploadPhoto(sessionId, photos[i], "solution", round);
      }
      props.setBusy("Wird korrigiert …");
      const r = await api<{ results: Task[]; next: string; help?: number[]; flagged?: boolean }>("grade", {
        session_id: sessionId,
        round,
        answers: due.map((t) => ({ idx: t.idx, answer: answers[t.idx] })),
        hints_used: hints.size,
      });
      props.setTasks(r.results.map((x) => ({ ...tasks.find((t) => t.idx === x.idx)!, ...x })));
      setAnswers({});
      setPhotos([]);
      if (r.help?.length) setHelpQueue((q) => [...q, ...r.help!.filter((i) => !q.includes(i) && !helps[i])]);
      if (r.next === "summary") setFinished(true);
      if (r.flagged) props.onFlagged();
    } catch (err) {
      props.setError((err as Error).message);
    } finally {
      props.setBusy("");
    }
  }

  if (loading || !tasks.length) return <div className="page"><p className="muted">Aufgaben werden erstellt …</p></div>;

  const canSubmit = !allDone && !finished && due.length > 0;
  return (
    <form className="page" onSubmit={submit}>
      <h2>{round === 1 ? "Übungsaufgaben" : "Zweiter Versuch"}</h2>
      {round === 2 && canSubmit && <p className="muted small">Versuch die Aufgaben mit „f“ noch einmal. Danach siehst du die Lösung.</p>}
      {tasks.map((t) => {
        const isDue = due.some((d) => d.idx === t.idx) && !allDone && !finished;
        const final = t.correct_2 ?? t.correct_1;
        const h = helps[t.idx];
        const showHelp = !!h || helpQueue.includes(t.idx);
        // Hilfe anbieten: offene Aufgabe oder (nach dem zweiten Versuch) falsch und noch ohne Hilfe
        const offerHelp = !showHelp && (isDue || (final === false && !h));
        const parents = h?.status === "parents";
        return (
          <div className="task" key={t.idx}>
            {final !== null && !helpOpen(t.idx) && (
              parents
                ? <span className="mark later" aria-label="mit Mama oder Papa anschauen">💬</span>
                : <span className="mark" aria-label={final ? "richtig" : "falsch"}>{final ? "✓" : "f"}</span>
            )}
            <div className="task-q">{t.idx}. {t.question}</div>
            <ReadAloud text={t.question} label="Aufgabe vorlesen" />
            {t.answer_1 && <div className="small">Deine Antwort: {t.answer_1}</div>}
            {t.comment_1 && <div className="hand">{t.comment_1}</div>}
            {t.answer_2 && <div className="small">Zweiter Versuch: {t.answer_2}</div>}
            {t.comment_2 && !(h && (h.status === "understood" || h.status === "parents")) && <div className="hand">{t.comment_2}</div>}
            {t.solution && <div className="small"><strong>Lösung:</strong> {t.solution}</div>}
            {isDue && (
              <>
                {round === 1 && (hints.has(t.idx) ? (
                  <p className="muted small">Tipp: {t.hint}</p>
                ) : (
                  <button type="button" className="link" onClick={() => setHints(new Set(hints).add(t.idx))}>Tipp zeigen</button>
                ))}
                <label htmlFor={`a${t.idx}`} className="sr-only">Antwort zu Aufgabe {t.idx}</label>
                <AutoTextarea id={`a${t.idx}`} submitOnEnter value={answers[t.idx] ?? ""} placeholder="Deine Antwort"
                  onChange={(e) => setAnswers({ ...answers, [t.idx]: e.target.value })} maxLength={500} autoComplete="off" />
              </>
            )}
            {offerHelp && (
              <button type="button" className="link help-button" disabled={!!helpBusy.kind || anyHelpOpen}
                onClick={() => setHelpQueue((q) => [...q, t.idx])}>🤔 {HELP_BUTTON}</button>
            )}
            {showHelp && (
              <TaskHelp
                help={h ?? null}
                busy={helpBusy.idx === t.idx ? helpBusy.kind : ""}
                message={helpMsg[t.idx] ?? ""}
                onAgain={() => helpCall(t.idx, "again", "explain")}
                onGotIt={() => helpCall(t.idx, "got_it", "check")}
                onAnswer={(a) => helpCall(t.idx, "answer", "answer", a)}
              />
            )}
          </div>
        );
      })}

      {anyHelpOpen ? (
        <p className="muted small">{HELP_OPEN_HINT}</p>
      ) : canSubmit ? (
        <>
          {props.needsPhoto && (
            <>
              <div style={{ fontWeight: 700, margin: "12px 0 4px" }}>Foto von deinem Rechenweg <span className="hint-label">(Pflicht in diesem Fach)</span></div>
              <input id="solphotos" className="file-input" type="file" accept="image/*" multiple onChange={(e) => { addPhotos(e.target.files); e.target.value = ""; }} />
              <label htmlFor="solphotos" className="button secondary file-button">📷 {photos.length ? "Noch ein Foto" : "Rechenweg fotografieren"}</label>
              <div className="thumbs">
                {photos.map((p, i) => (
                  <div className="thumb" key={p.previewUrl}>
                    <img src={p.previewUrl} alt={`Rechenweg ${i + 1}`} />
                    <button type="button" className="remove" aria-label="Foto entfernen" onClick={() => setPhotos((ps) => ps.filter((_, j) => j !== i))}>×</button>
                  </div>
                ))}
              </div>
            </>
          )}
          <p><button type="submit" className="block">Abgeben</button></p>
        </>
      ) : allDone || finished ? (
        <p><button type="button" className="block" onClick={props.onDone}>Weiter zur Zusammenfassung</button></p>
      ) : null}
    </form>
  );
}

function isResolved(t: { correct_1: boolean | null; correct_2: boolean | null }): boolean {
  return t.correct_1 === true || t.correct_2 !== null;
}

// ---------------------------------------------------------------- Schritt 4: Zusammenfassung

function SummaryStep({ sessionId, setError, onDone }: { sessionId: string; setError: (s: string) => void; onDone: (r: CompleteResult) => void }) {
  const [text, setText] = useState("");
  const [feedback, setFeedback] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError("");
    setFeedback("");
    setBusy(true);
    try {
      const r = await api<CompleteResult>("complete", { session_id: sessionId, summary: text });
      if (r.ok) onDone(r);
      else setFeedback(r.kommentar);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="page" onSubmit={submit}>
      <h2>Zusammenfassung</h2>
      <label htmlFor="summary">Was hast du heute verstanden? Ein bis zwei Sätze in deinen eigenen Worten.</label>
      <Dictation value={text} onText={setText} maxLength={1000} label="Zusammenfassung">
        <AutoTextarea rows={3} id="summary" value={text} onChange={(e) => setText(e.target.value)} maxLength={1000} required />
      </Dictation>
      {feedback && <p className="hand" role="status">{feedback}</p>}
      <p><button type="submit" className="block" disabled={busy || text.trim().length < 5}>{busy ? "Wird geprüft …" : "Fertig"}</button></p>
    </form>
  );
}
