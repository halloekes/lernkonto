// Heute-Screen (SPEC 5.1) – Phase 1 ohne Schuldaten: freie Fachwahl.
import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { api } from "../../lib/api";
import { dayWord, euro } from "../../lib/format";
import { supabase, type Profile } from "../../lib/supabase";
import { SUBJECTS } from "./subjects";

interface TodayStatus {
  balance_cents: number;
  streak: number;
  done_today: boolean;
  open_session: { id: string; subject: string; status: string } | null;
}

export default function Today({ profile }: { profile: Profile }) {
  const [status, setStatus] = useState<TodayStatus | null>(null);
  const [error, setError] = useState("");
  const [other, setOther] = useState("");
  const navigate = useNavigate();

  useEffect(() => {
    api<TodayStatus>("today").then(setStatus).catch((e) => setError(e.message));
  }, []);

  function start(subject: string) {
    navigate(`/einheit/neu?fach=${encodeURIComponent(subject)}`);
  }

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
        <div className="subjects">
          {SUBJECTS.map((s) => (
            <button key={s} type="button" onClick={() => start(s)}>{s}</button>
          ))}
        </div>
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

      <p className="muted small center">Du lernst hier mit einer KI. Sie kann sich irren – frag im Zweifel nach.</p>
    </main>
  );
}
