// „Meine Wünsche“ (SPEC-belohnungen 3): Wunschliste mit Fortschritt, Einlösen, eigene Einlösungen.
// Nur erreichbar, wenn Sterne für das Kind an sind (RLS liefert sonst nichts). Buchen nur über RPCs.
import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { supabase } from "../../lib/supabase";
import { shortDate } from "../../lib/format";
import { AURA, AURA_ICON, AURA_SYSTEM, aura, auraBadge } from "../../lib/wording";
import { AuraHistory } from "../../components/AuraHistory";
import { ProposeWish } from "../../components/ProposeWish";

interface Wish { id: string; title: string; emoji: string | null; stars: number }
interface Redemption { id: string; wish_id: string; stars: number; status: string; requested_at: string; note: string | null }

const STATUS: Record<string, string> = {
  requested: "wartet auf Mama oder Papa",
  approved: "bestätigt 🎉",
  declined: `abgelehnt, die ${AURA} ist zurück`,
  cancelled: `zurückgezogen, die ${AURA} ist zurück`,
};

export default function Wishes() {
  const [wishes, setWishes] = useState<Wish[] | null>(null);
  const [redemptions, setRedemptions] = useState<Redemption[]>([]);
  const [balance, setBalance] = useState(0);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");

  const load = useCallback(async () => {
    const [w, r, b] = await Promise.all([
      supabase.from("wishes").select("id, title, emoji, stars").eq("active", true).order("stars"),
      supabase.from("wish_redemptions").select("id, wish_id, stars, status, requested_at, note").order("requested_at", { ascending: false }).limit(30),
      supabase.from("star_balances").select("stars").maybeSingle(),
    ]);
    setWishes((w.data ?? []) as Wish[]);
    setRedemptions((r.data ?? []) as Redemption[]);
    setBalance(b.data?.stars ?? 0);
  }, []);
  useEffect(() => {
    load();
  }, [load]);

  const reserved = redemptions.filter((r) => r.status === "requested").reduce((s, r) => s + r.stars, 0);
  const openFor = (wishId: string) => redemptions.find((r) => r.wish_id === wishId && r.status === "requested");
  const title = (wishId: string) => {
    const w = wishes?.find((x) => x.id === wishId);
    return w ? `${w.emoji ? w.emoji + " " : ""}${w.title}` : "Wunsch";
  };

  async function redeem(w: Wish) {
    setError("");
    setBusy(w.id);
    const { error } = await supabase.rpc("redeem_wish", { p_wish: w.id });
    setBusy("");
    if (error) setError(error.message.includes("not enough") ? `Dafür reicht deine ${AURA} noch nicht.` : "Das hat nicht geklappt. Versuch es gleich noch einmal.");
    load();
  }
  async function cancel(r: Redemption) {
    setError("");
    setBusy(r.id);
    const { error } = await supabase.rpc("cancel_redemption", { p_redemption: r.id });
    setBusy("");
    if (error) setError("Das hat nicht geklappt. Versuch es gleich noch einmal.");
    load();
  }

  return (
    <main className="wrap">
      <div className="topbar">
        <h1>{AURA_ICON} {AURA_SYSTEM}</h1>
        <Link to="/">Zur Startseite</Link>
      </div>
      <section className="card">
        <div className="balance"><span className="marker">{auraBadge(balance)}</span></div>
        <p className="small muted" style={{ margin: "4px 0 0" }}>
          {AURA} frei{reserved > 0 && <> · {aura(reserved)} sind für offene Wünsche reserviert</>}. {AURA} gibt’s fürs Dranbleiben.
        </p>
      </section>
      {error && <p className="error" role="alert">{error}</p>}
      <section className="card">
        <h2 style={{ marginTop: 0 }}>Wunschliste</h2>
        {wishes === null && <p className="muted">Lädt …</p>}
        {wishes?.length === 0 && <p className="muted">Noch keine Wünsche. Sprich mit Mama oder Papa, was auf deine Liste soll.</p>}
        {wishes?.map((w) => {
          const open = openFor(w.id);
          const missing = Math.max(0, w.stars - balance);
          const pct = Math.min(100, Math.round((balance / w.stars) * 100));
          return (
            <div key={w.id} className="wish">
              <div className="row" style={{ justifyContent: "space-between" }}>
                <strong>{w.emoji && <span aria-hidden="true">{w.emoji} </span>}{w.title}</strong>
                <span className="small">kostet {aura(w.stars)}</span>
              </div>
              {!open && (
                <div className="meter" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} aria-label={`Fortschritt für ${w.title}`}>
                  <span style={{ width: `${pct}%` }} />
                </div>
              )}
              <p className="small muted" style={{ margin: "4px 0" }}>
                {open ? "Eingelöst – wartet auf Mama oder Papa." : missing > 0 ? `noch ${aura(missing)}` : `Genug ${AURA} gesammelt!`}
              </p>
              {open
                ? <button className="secondary" disabled={busy === open.id} onClick={() => cancel(open)}>Zurückziehen</button>
                : <button disabled={missing > 0 || busy === w.id} onClick={() => redeem(w)}>Einlösen</button>}
            </div>
          );
        })}
      </section>
      {redemptions.length > 0 && (
        <section className="card">
          <h2 style={{ marginTop: 0 }}>Eingelöst</h2>
          <ul className="plain">
            {redemptions.map((r) => (
              <li key={r.id} style={{ padding: "6px 0", borderBottom: "1px solid var(--line)" }}>
                <strong>{title(r.wish_id)}</strong> · {aura(r.stars)} · {shortDate(r.requested_at.slice(0, 10))}
                <div className="small muted">{STATUS[r.status] ?? r.status}</div>
                {r.note && <div className="small hand">„{r.note}“</div>}
              </li>
            ))}
          </ul>
        </section>
      )}
      <ProposeWish />
      <AuraHistory />
    </main>
  );
}
