// Heute-Screen (SPEC 5.1): Konto, Klassenarbeits-Karte, Fächer des maßgeblichen Schultags aus beste.schule
// (ausgefallene durchgestrichen). Ohne Schuldaten oder bei Ausfall der Schnittstelle: freie Fachwahl.
import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { api } from "../../lib/api";
import { berlinHour, dayWord, shortDate } from "../../lib/format";
import { supabase, type Profile } from "../../lib/supabase";
import { SUBJECTS } from "./subjects";
import { subjectsOfDay } from "../../lib/school";
import { callName, greeting, type Stars, primeStickers, type Progress } from "../../lib/progress";
import { NewReactions, type ChildReaction } from "../../components/Reactions";
import { TeamCard } from "../../components/TeamCard";
import { GoalPath, LevelBar, StickerShelf, WeekStrip } from "../../components/ProgressBits";
import { Logo } from "../../components/Brand";
import { AuraForm } from "../../components/AuraForm";
import { OtherLearning, type OtherEntry } from "../../components/OtherLearning";
import {
  AURA_SYSTEM, aura, auraBadge, AURA_ICON, TODAY_CHILD, type TodayState, OTHER_NUDGE_TODAY, OTHER_NUDGE_TODAY_LINK,
  OTHER_NUDGE_YESTERDAY, OTHER_NUDGE_YESTERDAY_LINK,
} from "../../lib/wording";
import { AuraNotes, type AuraNote } from "../../components/AuraNotes";
import { WishNews, type WishNewsItem } from "../../components/WishNews";

interface Exam {
  id: string;
  subject: string;
  date: string;
  title: string | null;
}

interface TodayStatus {
  today: string;
  stars?: Stars;
  aura_form?: number;
  reactions_new?: ChildReaction[];
  blitz?: { available: boolean; done_today: boolean; best: number | null } | null;
  team?: { units: number; of: number; reward: string | null; reached: boolean } | null;
  look?: { theme: string; avatar: string | null };
  streak: number;
  done_today: boolean;
  today_state?: TodayState;
  open_session_id?: string | null;
  after_15: boolean;
  open_session: { id: string; subject: string; status: string } | null;
  other_options?: { today: boolean; yesterday: boolean };
  yesterday_school?: boolean;
  aura_notes?: AuraNote[];
  wish_news?: WishNewsItem[];
  other_entries?: OtherEntry[];
  nickname?: string | null;
  progress?: Progress | null;
  school?: {
    connected: boolean;
    lesson_day: string | null;
    lessons: { period: number; subject: string; cancelled: boolean; topic: string | null }[];
    exams: Exam[];
  };
}

/** Beim Öffnen der Startbildschirm-App einmal direkt in die offene Einheit (DECISIONS 128); im Browser-Tab nicht. */
function resumeOnOpen(): boolean {
  const standalone = window.matchMedia?.("(display-mode: standalone)").matches || (navigator as { standalone?: boolean }).standalone === true;
  if (!standalone || sessionStorage.getItem("sigma:resumed")) return false;
  sessionStorage.setItem("sigma:resumed", "1");
  return true;
}

function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T12:00:00Z`) - Date.parse(`${from}T12:00:00Z`)) / 86400000);
}

function examLine(e: Exam, today: string): string {
  const n = daysBetween(today, e.date);
  const when = n === 0 ? "Heute!" : n === 1 ? "Morgen!" : `Noch ${n} Tage.`;
  return `${e.subject}-Arbeit am ${shortDate(e.date)} ${when}`;
}

export default function Today({ profile }: { profile: Profile }) {
  const [status, setStatus] = useState<TodayStatus | null>(null);
  const [error, setError] = useState("");
  const [other, setOther] = useState("");
  const [showAll, setShowAll] = useState(false);
  const [otherRequest, setOtherRequest] = useState<{ day: "today" | "yesterday"; n: number } | null>(null);
  const openOther = (day: "today" | "yesterday") => setOtherRequest((r) => ({ day, n: (r?.n ?? 0) + 1 }));
  const navigate = useNavigate();

  const [reload, setReload] = useState(0);
  useEffect(() => {
    api<TodayStatus>("today").then((s) => {
      setStatus(s);
      // App vom Startbildschirm geöffnet und eine Einheit ist offen: direkt dort weitermachen (einmal pro Start)
      if (s.open_session && resumeOnOpen()) return navigate(`/einheit/${s.open_session.id}`);
      if (s.progress) primeStickers(s.progress.stickers.filter((x) => x.earned).map((x) => x.id), `stickers:${profile.id}`);
    }).catch((e) => setError(e.message));
  }, [profile.id, reload]);

  function start(subject: string, topic?: string | null) {
    const q = new URLSearchParams({ fach: subject });
    if (topic) q.set("unterricht", topic);
    navigate(`/einheit/neu?${q}`);
  }
  function practice(e: Exam) {
    const q = new URLSearchParams({ fach: e.subject, arbeit: e.id, themen: e.title ?? "" });
    navigate(`/einheit/neu?${q}`);
  }

  const school = status?.school;
  const daySubjects = school?.lessons.length ? subjectsOfDay(school.lessons) : [];
  const useSchool = daySubjects.length > 0 && !showAll;
  const isToday = school?.lesson_day && status && school.lesson_day === status.today;
  const name = callName(status?.nickname, profile.display_name);
  const progress = status?.progress ?? null;
  const hello = status
    ? greeting({
      name,
      hour: berlinHour(),
      today: status.today,
      streak: status.streak,
      doneToday: status.done_today,
      goal: progress?.goals?.[0] ?? null,
      examToday: !!school?.exams.some((e) => e.date === status.today),
    })
    : null;

  return (
    <main className="wrap">
      <Logo size={88} />
      <div className="topbar">
        <h1>{status?.look?.avatar && <span aria-hidden="true">{status.look.avatar} </span>}{hello ? hello.title : `Hallo ${name}!`}</h1>
        <button className="link" onClick={() => supabase.auth.signOut()}>Abmelden</button>
      </div>
      {hello && <p className="greeting-line">{hello.line}</p>}

      {error && <p className="error" role="alert">{error}</p>}
      {status?.reactions_new && <NewReactions reactions={status.reactions_new} />}
      {status?.aura_notes && status.aura_notes.length > 0 && <AuraNotes notes={status.aura_notes} />}
      {status?.wish_news && status.wish_news.length > 0 && <WishNews items={status.wish_news} />}

      <section className="card" aria-label="Dein Konto">
        {status ? (
          <>
            <div className="row" style={{ justifyContent: "space-between", alignItems: "flex-start" }}>
              <div className="row" style={{ gap: 14, alignItems: "baseline", flexWrap: "wrap" }}>
                {status.stars && (
                  <Link to="/wuensche" className="balance star-chip" aria-label={`${AURA_SYSTEM}: ${aura(status.stars.balance)}, zu deinen Wünschen`} style={{ textDecoration: "none", color: "inherit" }}>
                    <span className="aura-title">{AURA_SYSTEM}</span>
                    <span className="marker">{auraBadge(status.stars.balance)}</span>
                    {status.stars.reserved > 0 && <span className="small muted"> ({status.stars.reserved} reserviert)</span>}
                  </Link>
                )}
              </div>
              <div className={`flame ${status.streak > 0 ? "lit" : ""}`} aria-label={`Serie: ${status.streak} ${dayWord(status.streak)}`}>
                <span aria-hidden="true">🔥</span>
                <strong>{status.streak}</strong>
              </div>
            </div>
            {status.stars && typeof status.aura_form === "number" && <AuraForm percent={status.aura_form} />}
            <div className="stats">
              <span>Serie: <strong>{status.streak} {dayWord(status.streak)}</strong></span>
              <TodayLine status={status} />
            </div>
            <OtherNudge status={status} onOpen={openOther} />
            {progress && (
              <>
                <WeekStrip week={progress.week} />
                {progress.goals.map((g) => <GoalPath key={g.kind} goal={g} doneToday={status.done_today} />)}
              </>
            )}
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
          <p className="muted small">Deinen Lerntag hast du heute schon geschafft. Üben kannst du trotzdem so viel du willst – das bringt dich auf deiner Stufe weiter.</p>
        )}
        {useSchool && school?.lesson_day && (
          <p className="muted small">{isToday ? "Deine Fächer heute" : `Deine Fächer vom ${shortDate(school.lesson_day)}`}:</p>
        )}
        <div className="subjects">
          {useSchool
            ? daySubjects.map((s) => (
              <button key={s.subject} type="button" className={s.cancelled ? "cancelled" : ""} onClick={() => start(s.subject, s.topic)}
                aria-label={s.cancelled ? `${s.subject} (fiel aus)` : s.topic ? `${s.subject}: ${s.topic}` : s.subject}>
                <span className="subject-name">{s.subject}</span>
                {s.topic && <span className="subject-topic">{s.topic}</span>}
              </button>
            ))
            : SUBJECTS.map((s) => (
              <button key={s} type="button" onClick={() => start(s)}><span className="subject-name">{s}</span></button>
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
        {status?.other_options && (
          <OtherLearning today={status.today} options={status.other_options} entries={status.other_entries ?? []}
            onSaved={() => setReload((n) => n + 1)} request={otherRequest} />
        )}
      </section>

      {progress && (
        <section className="card" aria-label="Deine Stufe und Sticker">
          <LevelBar level={progress.level} />
          <h2 className="small-heading">Deine Sticker</h2>
          <StickerShelf stickers={progress.stickers} />
        </section>
      )}

      {status?.team && <TeamCard team={status.team} />}
      {status?.blitz?.available && !status.blitz.done_today && (
        <section className="card blitz-offer">
          <p style={{ margin: 0 }}><strong>⚡ Blitzrunde?</strong> 5 schnelle Fragen aus deinen alten Aufgaben.{status.blitz.best !== null && <> Dein Rekord: {status.blitz.best} von 5.</>}</p>
          <p style={{ margin: "8px 0 0" }}><Link className="button secondary" to="/blitz">Blitzrunde starten</Link></p>
        </section>
      )}
      <p className="center">
        <Link to="/heft">📒 Mein Heft</Link>
        {status?.stars && <> · <Link to="/wuensche">{AURA_ICON} {AURA_SYSTEM}</Link></>}
        {" · "}<Link to="/look">🎨 Mein Look</Link>
      </p>
      <p className="muted small center">Du lernst hier mit einer KI. Sie kann sich irren – frag im Zweifel nach.</p>
    </main>
  );
}

/** „Heute: …“ – sagt klar, was heute noch fehlt (Zustand vom Server, Texte in wording.ts). */
function TodayLine({ status }: { status: TodayStatus }) {
  const state: TodayState = status.today_state ?? (status.done_today ? "done" : "none");
  const { lead, text } = TODAY_CHILD[state];
  const openId = status.open_session_id ?? status.open_session?.id ?? null;
  return (
    <span data-testid="today-state" data-state={state}>
      {lead}{" "}
      {state === "started" && openId
        ? <Link to={`/einheit/${openId}`}><strong>{text}</strong></Link>
        : <strong className={state === "done" ? "success" : ""}>{text}</strong>}
    </span>
  );
}

/** „Anders gelernt“ gut sichtbar in der Aura-Farming-Karte: solange heute noch kein Lerntag zählt, und wenn gestern
 *  ein Schultag ohne Lerntag war (nachtragbar nur bis heute). Öffnet das Formular unten auf der Seite. */
function OtherNudge({ status, onOpen }: { status: TodayStatus; onOpen: (day: "today" | "yesterday") => void }) {
  const o = status.other_options;
  if (!o) return null;
  const showToday = !status.done_today && o.today;
  const showYesterday = o.yesterday && status.yesterday_school === true;
  if (!showToday && !showYesterday) return null;
  return (
    <div className="other-nudge" data-testid="other-nudge">
      {showToday && (
        <p>
          {OTHER_NUDGE_TODAY}{" "}
          <button type="button" className="link strong" data-testid="other-nudge-today" onClick={() => onOpen("today")}>{OTHER_NUDGE_TODAY_LINK}</button>
        </p>
      )}
      {showYesterday && (
        <p>
          {OTHER_NUDGE_YESTERDAY}{" "}
          <button type="button" className="link strong" data-testid="other-nudge-yesterday" onClick={() => onOpen("yesterday")}>{OTHER_NUDGE_YESTERDAY_LINK}</button>
        </p>
      )}
    </div>
  );
}
