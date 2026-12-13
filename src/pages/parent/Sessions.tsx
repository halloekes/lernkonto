// Liste der Einheiten und Detailansicht mit Fotos (signierte, kurzlebige URLs).
import { useEffect, useState } from "react";
import { Link, Route, Routes, useParams, useSearchParams } from "react-router-dom";
import { supabase } from "../../lib/supabase";
import { shortDate } from "../../lib/format";
import type { Child } from "./Parent";
import { ReactionPicker } from "../../components/Reactions";
import { OtherEntryLine, type OtherRow } from "../../components/OtherEntries";
import { taskOutcome } from "../../lib/taskOutcome";
import { extraRoundsLabel, OUTCOME_LABEL } from "../../lib/wording";

const REVEAL_WHY = { button: "per Knopf „Lösungsweg zeigen“", auto: "nach 3 falschen Versuchen", parents: "nach drei Erklärungen, für dich markiert" } as const;

interface SessionRow {
  id: string;
  child_id: string;
  date: string;
  subject: string;
  mode: string;
  status: string;
  struggle: string;
  notes: string | null;
  topics: string | null;
  flagged: boolean;
  follow_ups: number;
  hints_used: number;
  first_correct: number | null;
  task_count: number | null;
  reflection: string | null;
  /** freiwillige Extra-Schwünge („Noch ein Schwung?“) */
  extra_rounds?: number;
}

const STATUS: Record<string, string> = {
  started: "angefangen",
  tasks_done: "Aufgaben fertig",
  completed: "abgeschlossen",
  abandoned: "abgebrochen",
};

export default function Sessions({ children, myId }: { children: Child[]; myId: string }) {
  return (
    <Routes>
      <Route index element={<SessionList children={children} />} />
      <Route path=":id" element={<SessionDetail children={children} myId={myId} />} />
    </Routes>
  );
}

function SessionList({ children }: { children: Child[] }) {
  const [params, setParams] = useSearchParams();
  const kid = params.get("kind") ?? "";
  const [rows, setRows] = useState<SessionRow[] | null>(null);
  const [limit, setLimit] = useState(30);
  const [others, setOthers] = useState<OtherRow[]>([]);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    let q = supabase.from("sessions").select("*").order("created_at", { ascending: false }).limit(limit);
    if (kid) q = q.eq("child_id", kid);
    q.then(({ data }) => setRows((data ?? []) as SessionRow[]));
    // „Anders gelernt“-Einträge erscheinen in derselben Liste (nach Datum einsortiert)
    let o = supabase.from("other_learning").select("id, child_id, date, kind, note, status").order("date", { ascending: false }).limit(limit);
    if (kid) o = o.eq("child_id", kid);
    o.then(({ data }) => setOthers((data ?? []) as OtherRow[]));
  }, [kid, limit, tick]);

  const manages = (id: string) => children.find((c) => c.id === id)?.manages ?? false;
  // Einträge vor den Einheiten desselben Tags bzw. zwischen die Tage einsortieren
  const oldest = rows?.length && rows.length >= limit ? rows[rows.length - 1].date : "";
  const othersShown = others.filter((o) => o.date >= oldest);
  const othersBefore = (date: string, next: string | null) => othersShown.filter((o) => o.date >= date && (next === null || o.date < next));

  const name = (id: string) => children.find((c) => c.id === id)?.display_name ?? "";

  return (
    <>
      <div className="row" style={{ marginBottom: 10 }}>
        <label htmlFor="kidfilter" className="sr-only">Kind</label>
        <select id="kidfilter" value={kid} onChange={(e) => setParams(e.target.value ? { kind: e.target.value } : {})} style={{ maxWidth: 240 }}>
          <option value="">Alle Kinder</option>
          {children.map((c) => <option key={c.id} value={c.id}>{c.display_name}</option>)}
        </select>
      </div>
      {rows === null && <p className="muted">Lädt …</p>}
      {rows?.length === 0 && othersShown.length === 0 && <p className="muted">Noch keine Einheiten.</p>}
      {rows?.length === 0 && othersShown.map((o) => <OtherCard key={o.id} row={o} name={name(o.child_id)} canRevoke={manages(o.child_id)} onChanged={() => setTick((t) => t + 1)} />)}
      {rows?.map((s, i) => (
        <div key={s.id}>
        {othersBefore(s.date, i === 0 ? null : rows[i - 1].date).map((o) => (
          <OtherCard key={o.id} row={o} name={name(o.child_id)} canRevoke={manages(o.child_id)} onChanged={() => setTick((t) => t + 1)} />
        ))}
        <Link to={`/eltern/einheiten/${s.id}`} className="card" style={{ display: "block", color: "inherit", textDecoration: "none" }}>
          <div className="row">
            <strong>{name(s.child_id)} · {s.subject}</strong>
            {s.mode === "exam_prep" && <span className="muted small">Klassenarbeit</span>}
            {s.flagged && <span className="error small" style={{ margin: 0, padding: "0 6px" }}>bitte ansehen</span>}
            <span className="spacer" />
            <span className="muted small">{shortDate(s.date)}</span>
          </div>
          <div className="small">Hing bei: {s.struggle}</div>
          <div className="small muted">
            {STATUS[s.status] ?? s.status}
            {s.task_count ? ` · erster Versuch ${s.first_correct ?? 0}/${s.task_count}` : ""}
            {` · Tipps ${s.hints_used} · Nachfragen ${s.follow_ups}`}
            {s.extra_rounds ? ` · ${extraRoundsLabel(s.extra_rounds)}` : ""}
          </div>
        </Link>
        </div>
      ))}
      {rows && rows.length > 0 && othersShown.filter((o) => o.date < rows[rows.length - 1].date).map((o) => (
        <OtherCard key={o.id} row={o} name={name(o.child_id)} canRevoke={manages(o.child_id)} onChanged={() => setTick((t) => t + 1)} />
      ))}
      {rows && rows.length >= limit && <button className="secondary block" onClick={() => setLimit(limit + 30)}>Ältere laden</button>}
    </>
  );
}

interface TaskRow {
  idx: number;
  question: string;
  hint: string;
  solution: string;
  answer_1: string | null;
  correct_1: boolean | null;
  comment_1: string | null;
  answer_2: string | null;
  correct_2: boolean | null;
  comment_2: string | null;
  comment_3?: string | null;
  answer_3: string | null;
  correct_3: boolean | null;
  hint_shown: boolean;
  tips: { text: string }[] | null;
  revealed_at: string | null;
  reveal_reason: "button" | "auto" | "parents" | null;
}

interface ParentHelp {
  task_idx: number;
  topic: string;
  reason: string;
  status: "explaining" | "checking" | "understood" | "parents";
  explanations: { text: string }[];
  checks: { question: string; answer: string; correct: boolean }[];
}

interface Photo {
  id: string;
  kind: string;
  round: number | null;
  task_idx: number | null;
  storage_path: string;
  url?: string;
}

function SessionDetail({ children, myId }: { children: Child[]; myId: string }) {
  const { id } = useParams();
  const [s, setS] = useState<SessionRow | null>(null);
  const [messages, setMessages] = useState<{ role: string; content: string }[]>([]);
  const [tasks, setTasks] = useState<TaskRow[]>([]);
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [big, setBig] = useState<string | null>(null);
  const [helps, setHelps] = useState<ParentHelp[]>([]);

  useEffect(() => {
    if (!id) return;
    (async () => {
      const [{ data: sess }, { data: msgs }, { data: t }, { data: ph }, { data: hl }] = await Promise.all([
        supabase.from("sessions").select("*").eq("id", id).maybeSingle(),
        supabase.from("session_messages").select("role, content").eq("session_id", id).order("created_at"),
        supabase.rpc("parent_session_tasks", { p_session: id }),
        supabase.from("session_photos").select("id, kind, round, task_idx, storage_path").eq("session_id", id).order("created_at"),
        supabase.from("task_help").select("task_idx, topic, reason, status, explanations, checks").eq("session_id", id),
      ]);
      setHelps((hl ?? []) as ParentHelp[]);
      setS(sess as SessionRow);
      setMessages(msgs ?? []);
      setTasks((t ?? []) as TaskRow[]);
      const list = (ph ?? []) as Photo[];
      if (list.length) {
        const { data: signed } = await supabase.storage.from("photos").createSignedUrls(list.map((p) => p.storage_path), 300);
        const byPath = new Map((signed ?? []).map((x) => [x.path, x.signedUrl]));
        setPhotos(list.map((p) => ({ ...p, url: byPath.get(p.storage_path) ?? undefined })));
      }
    })();
  }, [id]);

  if (!s) return <p className="muted">Lädt …</p>;
  const name = children.find((c) => c.id === s.child_id)?.display_name ?? "";
  const material = photos.filter((p) => p.kind === "material");
  // alte Rechenweg-Fotos pro Runde (ohne Aufgabe); neue hängen an der Aufgabe (Rechenweg und Notizblock)
  const solution = photos.filter((p) => p.kind === "solution" && p.task_idx === null);
  const ofTask = (idx: number, kind: string) => photos.filter((p) => p.task_idx === idx && p.kind === kind);

  return (
    <>
      <p><Link to="/eltern/einheiten">← Alle Einheiten</Link></p>
      <div className="page">
        <h2>{name} · {s.subject} · {shortDate(s.date)}</h2>
        {s.flagged && <p className="notice">Die KI hat hier Anzeichen von Belastung bemerkt und das Kind ermutigt, mit euch zu sprechen.</p>}
        <p className="small muted">{STATUS[s.status] ?? s.status} · Tipps {s.hints_used} · Nachfragen {s.follow_ups}{s.task_count ? ` · erster Versuch ${s.first_correct ?? 0}/${s.task_count}` : ""}{s.extra_rounds ? <span data-testid="extra-rounds">{` · ${extraRoundsLabel(s.extra_rounds)}`}</span> : null}</p>
        <h3>Hing bei</h3>
        <p>{s.struggle}</p>
        {s.notes && <><h3>Worum es ging</h3><p>{s.notes}</p></>}
        {s.topics && <><h3>Themen der Klassenarbeit</h3><p>{s.topics}</p></>}

        <h3>Fotos vom Stoff</h3>
        <PhotoRow photos={material} onOpen={setBig} />

        <h3>Erklärung und Nachfragen</h3>
        {messages.filter((m, i) => !(i === 0 && m.role === "user")).map((m, i) => (
          m.role === "user"
            ? <p key={i} className="question-bubble">Frage: {m.content.replace(/^Nachfrage: <kind>|<\/kind>$/g, "")}</p>
            : <div key={i} className="explanation" style={{ marginBottom: 10 }}>{m.content}</div>
        ))}

        {tasks.length > 0 && <h3>Aufgaben</h3>}
        {tasks.map((t) => {
          const o = taskOutcome(t, helps.some((h) => h.task_idx === t.idx && h.explanations.length > 0), s.status !== "started");
          return (
            <div key={t.idx} className="task">
              {o && <span className="mark">{o === "revealed" ? "👀" : "✓"}</span>}
              <div className="task-q">{t.idx}. {t.question}</div>
              {o && <div className={`small outcome-${o}`} data-testid="parent-outcome" data-outcome={o}><strong>{OUTCOME_LABEL[o]}</strong>{o === "revealed" && t.reveal_reason ? ` (${REVEAL_WHY[t.reveal_reason]})` : ""}</div>}
              <div className="small">1. Versuch: {t.answer_1 ?? "–"} {t.correct_1 === true ? "✓" : t.correct_1 === false ? "✗" : ""}</div>
              {t.comment_1 && <div className="hand">{t.comment_1}</div>}
              {t.answer_2 && <div className="small">2. Versuch: {t.answer_2} {t.correct_2 ? "✓" : "✗"}</div>}
              {t.comment_2 && <div className="hand">{t.comment_2}</div>}
              {t.answer_3 && <div className="small">3. Versuch: {t.answer_3} {t.correct_3 ? "✓" : "✗"}</div>}
              {t.comment_3 && <div className="hand">{t.comment_3}</div>}
              {t.hint_shown && <div className="small">Tipp (vor dem ersten Versuch): {t.hint}</div>}
              {(t.tips ?? []).map((x, i) => <div key={i} className="small" data-testid="parent-tip">Tipp auf Wunsch: {x.text}</div>)}
              <div className="small muted" style={{ whiteSpace: "pre-line" }}>Lösung: {t.solution}</div>
              {ofTask(t.idx, "scratch").length > 0 && (
                <div className="small" data-testid="parent-scratch"><strong>Notizblock:</strong><PhotoRow photos={ofTask(t.idx, "scratch")} onOpen={setBig} label="Notizblock" /></div>
              )}
              {ofTask(t.idx, "solution").length > 0 && (
                <div className="small"><strong>Rechenweg:</strong><PhotoRow photos={ofTask(t.idx, "solution")} onOpen={setBig} /></div>
              )}
              {helps.filter((h) => h.task_idx === t.idx).map((h) => <HelpDetails key={h.task_idx} help={h} />)}
            </div>
          );
        })}

        {solution.length > 0 && <><h3>Lösungswege</h3><PhotoRow photos={solution} onOpen={setBig} /></>}

        <h3>Zusammenfassung</h3>
        <p>{s.reflection ?? <span className="muted">–</span>}</p>
        {s.status === "completed" && <ReactionPicker sessionId={s.id} myId={myId} />}
      </div>

      {big && (
        <div className="overlay" role="dialog" aria-label="Foto" onClick={() => setBig(null)}>
          <img src={big} alt="Foto in voller Größe" />
          <button onClick={() => setBig(null)}>Schließen</button>
        </div>
      )}
    </>
  );
}

function PhotoRow({ photos, onOpen, label = "Foto" }: { photos: Photo[]; onOpen: (u: string) => void; label?: string }) {
  if (!photos.length) return <p className="muted small">Keine.</p>;
  return (
    <div className="thumbs">
      {photos.map((p, i) => (
        <button key={p.id} type="button" className="thumb" onClick={() => p.url && onOpen(p.url)} aria-label={`${label} ${i + 1} groß anzeigen`}>
          {p.url ? <img src={p.url} alt="" /> : "…"}
        </button>
      ))}
    </div>
  );
}

/** Ausführliche Hilfe zu einer Aufgabe: Erklärungen, Prüfaufgaben und Ergebnis (nur Elternansicht). */
function HelpDetails({ help }: { help: ParentHelp }) {
  const why = { button: "„Versteh ich nicht“ getippt", stuck: "„keine Ahnung“ o. Ä. geantwortet", wrong_twice: "zweimal falsch", after_solution: "„Versteh ich trotzdem nicht“ nach dem Lösungsweg" }[help.reason] ?? help.reason;
  const result = { understood: "„Jetzt hab ich’s“ getippt", parents: "noch nicht verstanden – für dich markiert", explaining: "Erklärung noch offen", checking: "Prüfaufgabe noch offen" }[help.status];
  return (
    <details className="help-old" style={{ marginTop: 6 }}>
      <summary>Ausführliche Hilfe{help.topic ? ` zu „${help.topic}“` : ""}: {help.explanations.length} Erklärung(en), {result} <span className="muted">({why})</span></summary>
      {help.explanations.map((e, i) => <div key={i} className="explanation" style={{ margin: "6px 0" }}><strong>Erklärung {i + 1}:</strong>{"\n"}{e.text}</div>)}
      {help.checks.map((c, i) => (
        <div key={i} className="small">Prüfaufgabe: {c.question} – Antwort: {c.answer || "–"} {c.correct ? "✓" : "✗"}</div>
      ))}
    </details>
  );
}

/** „Anders gelernt“ in der Einheiten-Liste (docs/DECISIONS.md 104). */
function OtherCard({ row, name, canRevoke, onChanged }: { row: OtherRow; name: string; canRevoke: boolean; onChanged: () => void }) {
  return (
    <div className="card other-card">
      <OtherEntryLine row={row} canRevoke={canRevoke} onChanged={onChanged} prefix={`${name} · `} />
    </div>
  );
}
