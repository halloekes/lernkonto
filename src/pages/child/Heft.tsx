// „Mein Heft“ (SPEC 5.2a): Archiv der eigenen Einheiten nach Fach und Datum – Fotos, Erklärung, Aufgaben mit
// Korrektur. Keine Geldbeträge, keine Statistik. Liest direkt über RLS (nur eigene Daten); Aufgaben über die
// View ohne Musterlösung, Fotos über kurzlebige signierte URLs.
import { useEffect, useMemo, useState } from "react";
import { Link, Route, Routes, useParams } from "react-router-dom";
import { supabase } from "../../lib/supabase";
import { shortDate } from "../../lib/format";
import { ReadAloud } from "../../components/ReadAloud";
import { HeftReactions } from "../../components/Reactions";
import { taskOutcome } from "../../lib/taskOutcome";
import { OUTCOME_LABEL } from "../../lib/wording";

interface Entry {
  id: string;
  date: string;
  subject: string;
  mode: string;
  status: string;
  struggle: string;
}

export default function Heft() {
  return (
    <main className="wrap">
      <Routes>
        <Route index element={<HeftList />} />
        <Route path=":id" element={<HeftEntry />} />
      </Routes>
    </main>
  );
}

function HeftList() {
  const [entries, setEntries] = useState<Entry[] | null>(null);
  const [subject, setSubject] = useState("");

  useEffect(() => {
    supabase
      .from("sessions")
      .select("id, date, subject, mode, status, struggle")
      .order("date", { ascending: false })
      .order("created_at", { ascending: false })
      .limit(500)
      .then(({ data }) => setEntries((data ?? []) as Entry[]));
  }, []);

  const subjects = useMemo(() => [...new Set((entries ?? []).map((e) => e.subject))].sort((a, b) => a.localeCompare(b, "de")), [entries]);
  const shown = (entries ?? []).filter((e) => !subject || e.subject === subject);

  return (
    <>
      <div className="topbar">
        <h1>Mein Heft</h1>
        <Link to="/">Zurück</Link>
      </div>
      {entries === null && <p className="muted">Lädt …</p>}
      {entries?.length === 0 && <p className="muted">Hier sammeln sich deine Einheiten. Fang einfach mit der ersten an.</p>}
      {subjects.length > 1 && (
        <div className="subjects" style={{ marginBottom: 12 }}>
          <button type="button" className={subject === "" ? "" : "secondary"} onClick={() => setSubject("")}>Alle</button>
          {subjects.map((s) => (
            <button key={s} type="button" className={subject === s ? "" : "secondary"} onClick={() => setSubject(s)}>{s}</button>
          ))}
        </div>
      )}
      <ul className="plain-list">
        {shown.map((e) => (
          <li key={e.id} className="card">
            <Link to={`/heft/${e.id}`}>
              <strong>{e.subject}</strong> · {shortDate(e.date)}{e.mode === "exam_prep" ? " · Klassenarbeit" : ""}
            </Link>
            <div className="muted small">{e.struggle}</div>
          </li>
        ))}
      </ul>
    </>
  );
}

interface Task {
  idx: number;
  question: string;
  answer_1: string | null;
  correct_1: boolean | null;
  comment_1: string | null;
  answer_2: string | null;
  correct_2: boolean | null;
  comment_2: string | null;
  answer_3: string | null;
  correct_3: boolean | null;
  hint_shown: boolean;
  tips: { text: string }[];
  revealed_at: string | null;
}

function HeftEntry() {
  const { id } = useParams();
  const [s, setS] = useState<(Entry & { notes: string | null; topics: string | null; reflection: string | null }) | null>(null);
  const [messages, setMessages] = useState<{ role: string; content: string }[]>([]);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [photos, setPhotos] = useState<{ kind: string; url: string }[]>([]);
  const [big, setBig] = useState<string | null>(null);

  useEffect(() => {
    if (!id) return;
    (async () => {
      const [{ data: sess }, { data: msgs }, { data: t }, { data: ph }] = await Promise.all([
        supabase.from("sessions").select("id, date, subject, mode, status, struggle, notes, topics, reflection").eq("id", id).maybeSingle(),
        supabase.from("session_messages").select("role, content").eq("session_id", id).order("created_at"),
        supabase.from("session_tasks_public").select("idx, question, answer_1, correct_1, comment_1, answer_2, correct_2, comment_2, answer_3, correct_3, hint_shown, tips, revealed_at").eq("session_id", id).order("idx"),
        supabase.from("session_photos").select("kind, storage_path").eq("session_id", id).order("created_at"),
      ]);
      setS(sess as typeof s);
      setMessages(msgs ?? []);
      setTasks((t ?? []) as Task[]);
      const list = ph ?? [];
      if (list.length) {
        const { data: signed } = await supabase.storage.from("photos").createSignedUrls(list.map((p) => p.storage_path), 300);
        const byPath = new Map((signed ?? []).map((x) => [x.path, x.signedUrl]));
        setPhotos(list.map((p) => ({ kind: p.kind, url: byPath.get(p.storage_path) ?? "" })).filter((p) => p.url));
      }
    })();
  }, [id]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!s) return <p className="muted">Lädt …</p>;
  const material = photos.filter((p) => p.kind === "material");
  const solution = photos.filter((p) => p.kind === "solution");
  const scratch = photos.filter((p) => p.kind === "scratch");
  const shownMessages = messages.filter((m, i) => !(i === 0 && m.role === "user"));
  const explanation = shownMessages.filter((m) => m.role === "assistant").map((m) => m.content).join("\n\n");

  return (
    <>
      <div className="topbar">
        <h1>{s.subject}</h1>
        <Link to="/heft">Zurück</Link>
      </div>
      <div className="page">
        <p className="muted small">{shortDate(s.date)}{s.mode === "exam_prep" ? " · Übung für eine Klassenarbeit" : ""}</p>
        <h3>Da hing ich</h3>
        <p>{s.struggle}</p>
        {s.topics && <><h3>Themen der Klassenarbeit</h3><p>{s.topics}</p></>}

        {material.length > 0 && <><h3>Stoff</h3><Thumbs urls={material.map((p) => p.url)} onOpen={setBig} /></>}

        {shownMessages.length > 0 && (
          <>
            <div className="row" style={{ justifyContent: "space-between", alignItems: "center" }}>
              <h3>Erklärung</h3>
              <ReadAloud text={explanation} />
            </div>
            {shownMessages.map((m, i) => (
              m.role === "user"
                ? <p key={i} className="question-bubble">Meine Frage: {m.content.replace(/^Nachfrage: <kind>|<\/kind>$/g, "")}</p>
                : <div key={i} className="explanation" style={{ marginBottom: 10 }}>{m.content}</div>
            ))}
          </>
        )}

        {tasks.length > 0 && <h3>Aufgaben</h3>}
        {tasks.map((t) => {
          const o = taskOutcome(t, false, s.status !== "started");
          return (
            <div key={t.idx} className="task">
              {o && <span className="mark">{o === "revealed" ? "👀" : "✓"}</span>}
              <div className="task-q">{t.idx}. {t.question}</div>
              {o && o !== "ok" && <div className="small muted">{OUTCOME_LABEL[o]}</div>}
              <div className="small">Meine Antwort: {t.answer_1 ?? "–"} {t.correct_1 === true ? "✓" : t.correct_1 === false ? "✗" : ""}</div>
              {t.comment_1 && <div className="hand">{t.comment_1}</div>}
              {t.answer_2 && <div className="small">2. Versuch: {t.answer_2} {t.correct_2 ? "✓" : "✗"}</div>}
              {t.comment_2 && <div className="hand">{t.comment_2}</div>}
              {t.answer_3 && <div className="small">3. Versuch: {t.answer_3} {t.correct_3 ? "✓" : "✗"}</div>}
              {(t.tips ?? []).map((x, i) => <div key={i} className="small">Tipp: {x.text}</div>)}
            </div>
          );
        })}

        {solution.length > 0 && <><h3>Mein Rechenweg</h3><Thumbs urls={solution.map((p) => p.url)} onOpen={setBig} /></>}
        {scratch.length > 0 && <><h3>Mein Notizblock</h3><Thumbs urls={scratch.map((p) => p.url)} onOpen={setBig} /></>}

        {s.reflection && <><h3>Meine Zusammenfassung</h3><p>{s.reflection}</p></>}
        <HeftReactions sessionId={s.id} />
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

function Thumbs({ urls, onOpen }: { urls: string[]; onOpen: (u: string) => void }) {
  return (
    <div className="thumbs">
      {urls.map((u, i) => (
        <button key={u} type="button" className="thumb" onClick={() => onOpen(u)} aria-label={`Foto ${i + 1} groß anzeigen`}>
          <img src={u} alt="" />
        </button>
      ))}
    </div>
  );
}
