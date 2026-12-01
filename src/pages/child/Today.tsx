// Heute-Screen (SPEC 5.1): Konto, Klassenarbeits-Karte, Fächer des maßgeblichen Schultags aus beste.schule
// (ausgefallene durchgestrichen). Ohne Schuldaten oder bei Ausfall der Schnittstelle: freie Fachwahl.
import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { api } from "../../lib/api";
import { dayWord, euro, shortDate } from "../../lib/format";
import { supabase, type Profile } from "../../lib/supabase";
import { SUBJECTS } from "./subjects";

interface Exam {
  id: string;
  subject: string;
  date: string;
  title: string | null;
}

interface TodayStatus {
  today: string;
  balance_cents: number;
  streak: number;
  done_today: boolean;
  after_15: boolean;
  open_session: { id: string; subject: string; status: string } | null;
  school?: {
    connected: boolean;
    lesson_day: string | null;
    lessons: { period: number; subject: string; cancelled: boolean }[];
    exams: Exam[];
  };
}

function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T12:00:00Z`) - Date.parse(`${from}T12:00:00Z`)) / 86400000);
}

function examLine(e: Exam, today: string): string {
  const n = daysBetween(today, e.date);
  const when = n === 0 ? "Heute!" : n === 1 ? "Morgen!" : `Noch ${n} Tage.`;
  return `${e.subject}-Arbeit am ${shortDate(e.date)} ${when}`;
}

/** Fächer eines Tages, je Fach einmal; ein Fach gilt als ausgefallen, wenn alle seine Stunden ausfallen. */
function subjectsOfDay(lessons: { subject: string; cancelled: boolean }[]) {
  const map = new Map<string, boolean>();
  for (const l of lessons) map.set(l.subject, (map.get(l.subject) ?? true) && l.cancelled);
  return [...map].map(([subject, cancelled]) => ({ subject, cancelled }));
}

export default function Today({ profile }: { profile: Profile }) {
  const [status, setStatus] = useState<TodayStatus | null>(null);
  const [error, setError] = useState("");
  const [other, setOther] = useState("");
  const [showAll, setShowAll] = useState(false);
  const navigate = useNavigate();

  useEffect(() => {
    api<TodayStatus>("today").then(setStatus).catch((e) => setError(e.message));
  }, []);

  function start(subject: string) {
    navigate(`/einheit/neu?fach=${encodeURIComponent(subject)}`);
  }
  function practice(e: Exam) {
    const q = new URLSearchParams({ fach: e.subject, arbeit: e.id, themen: e.title ?? "" });
    navigate(`/einheit/neu?${q}`);
  }

  const school = status?.school;
  const daySubjects = school?.lessons.length ? subjectsOfDay(school.lessons) : [];
  const useSchool = daySubjects.length > 0 && !showAll;
  const isToday = school?.lesson_day && status && school.lesson_day === status.today;

  return (
    <main className="wrap">
      <div className="topbar">
        <h1>Hallo {profile.display_name}</h1>
        <button className="link" onClick={() => supabase.auth.signOut()}>Abmelden</button>
      </div>

      {error && <p className="error" role="alert">{error}</p>}

      <section className="card" aria-label="Dein Konto">
        {status ? (
          <>
            <div className="balance"><span className="marker">{euro(status.balance_cents)}</span></div>
            <div className="stats">
              <span>Serie: <strong>{status.streak} {dayWord(status.streak)}</strong></span>
              <span>Heute: <strong className={status.done_today ? "success" : ""}>{status.done_today ? "geschafft ✓" : "noch offen"}</strong></span>
            </div>
          </>
        ) : (
          !error && <p className="muted">Lädt …</p>
        )}
      </section>

      {status && school?.exams.map((e) => (
        <section className="card exam-card" key={e.id} aria-label="Klassenarbeit">
          <p><strong>{examLine(e, status.today)}</strong></p>
          {e.title && <p className="muted small">{e.title}</p>}
          <button type="button" onClick={() => practice(e)}>Dafür üben</button>
        </section>
      ))}

      {status?.open_session && (
        <section className="card">
          <p>Du hast heute schon mit <strong>{status.open_session.subject}</strong> angefangen.</p>
          <Link className="button" to={`/einheit/${status.open_session.id}`}>Weitermachen</Link>
        </section>
      )}

      <section className="page">
        <h2>Was nimmst du dir vor?</h2>
        {status?.done_today && (
          <p className="muted small">Für heute hast du dein Geld schon verdient. Üben kannst du trotzdem so viel du willst.</p>
        )}
        {useSchool && school?.lesson_day && (
          <p className="muted small">{isToday ? "Deine Fächer heute" : `Deine Fächer vom ${shortDate(school.lesson_day)}`}:</p>
        )}
        <div className="subjects">
          {useSchool
            ? daySubjects.map((s) => (
              <button key={s.subject} type="button" className={s.cancelled ? "cancelled" : ""} onClick={() => start(s.subject)}
                aria-label={s.cancelled ? `${s.subject} (fiel aus)` : s.subject}>
                {s.subject}
              </button>
            ))
            : SUBJECTS.map((s) => (
              <button key={s} type="button" onClick={() => start(s)}>{s}</button>
            ))}
        </div>
        {daySubjects.length > 0 && (
          <p className="small">
            <button type="button" className="link" onClick={() => setShowAll(!showAll)}>
              {showAll ? "Nur meine Fächer zeigen" : "Anderes Fach wählen"}
            </button>
          </p>
        )}
        <form
          className="row"
          style={{ marginTop: 12 }}
          onSubmit={(e) => {
            e.preventDefault();
            if (other.trim()) start(other.trim());
          }}
        >
          <label htmlFor="other" className="sr-only">Anderes Fach</label>
          <input id="other" type="text" placeholder="Anderes Fach …" value={other} onChange={(e) => setOther(e.target.value)} style={{ flex: 1 }} maxLength={60} />
          <button type="submit" className="secondary" disabled={!other.trim()}>Los</button>
        </form>
      </section>

      <p className="center"><Link to="/heft">📒 Mein Heft</Link></p>
      <p className="muted small center">Du lernst hier mit einer KI. Sie kann sich irren – frag im Zweifel nach.</p>
    </main>
  );
}
