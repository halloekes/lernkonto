// Kind schlägt Wünsche vor (docs/DECISIONS.md 120 ff.): Formular und „Meine Vorschläge“ auf der Wunschliste.
// Offene Vorschläge „warten auf Freigabe“ und sind nicht einlösbar; abgelehnte zeigen die Nachricht der Eltern
// und lassen sich ausblenden. Höchstens 5 offene Vorschläge. Den Preis legen die Eltern fest.
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { supabase } from "../lib/supabase";
import { api } from "../lib/api";
import {
  AURA, PROPOSAL_DECLINED, PROPOSAL_HIDE, PROPOSAL_LIMIT, PROPOSAL_WAITING, PROPOSALS_TITLE, PROPOSE_BUTTON, PROPOSE_INTRO,
  PROPOSE_SUBMIT, PROPOSE_TITLE,
} from "../lib/wording";

interface Proposal { id: string; title: string; emoji: string | null; status: "open" | "approved" | "declined"; decline_message: string | null; hidden: boolean }

const MAX_OPEN = 5;

export function ProposeWish() {
  const [rows, setRows] = useState<Proposal[]>([]);
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState("");
  const [emoji, setEmoji] = useState("");
  const [note, setNote] = useState("");
  const [stars, setStars] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    const { data } = await supabase.from("wish_proposals").select("id, title, emoji, status, decline_message, hidden")
      .neq("status", "approved").eq("hidden", false).order("created_at", { ascending: false });
    setRows((data ?? []) as Proposal[]);
  }, []);
  useEffect(() => {
    load();
  }, [load]);

  const openCount = rows.filter((r) => r.status === "open").length;

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError("");
    setMsg("");
    setBusy(true);
    try {
      const r = await api<{ message: string }>("wish_proposal", { title, emoji, note, stars: stars.trim() || null });
      setMsg(r.message);
      setTitle("");
      setEmoji("");
      setNote("");
      setStars("");
      setOpen(false);
      load();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function hide(id: string) {
    await supabase.rpc("hide_wish_proposal", { p_id: id });
    load();
  }

  return (
    <section className="card" aria-label={PROPOSALS_TITLE} data-testid="proposals">
      {rows.length > 0 && (
        <>
          <h2 style={{ marginTop: 0 }}>{PROPOSALS_TITLE}</h2>
          <ul className="plain">
            {rows.map((r) => (
              <li key={r.id} data-testid="proposal" data-status={r.status} style={{ padding: "6px 0", borderBottom: "1px solid var(--line)" }}>
                {r.emoji && <span aria-hidden="true">{r.emoji} </span>}<strong>{r.title}</strong>
                <span className="small muted"> · {r.status === "open" ? PROPOSAL_WAITING : PROPOSAL_DECLINED}</span>
                {r.status === "declined" && r.decline_message && <div className="small hand">„{r.decline_message}“</div>}
                {r.status === "declined" && <> <button type="button" className="link small" onClick={() => hide(r.id)}>{PROPOSAL_HIDE}</button></>}
              </li>
            ))}
          </ul>
        </>
      )}
      {msg && <p className="success small" role="status">{msg}</p>}
      {!open ? (
        <p style={{ margin: rows.length ? "10px 0 0" : 0 }}>
          <button type="button" className="secondary" disabled={openCount >= MAX_OPEN} onClick={() => { setOpen(true); setMsg(""); }}>💡 {PROPOSE_BUTTON}</button>
          {openCount >= MAX_OPEN && <span className="small muted"> {PROPOSAL_LIMIT}</span>}
        </p>
      ) : (
        <form onSubmit={submit} data-testid="propose-form">
          <h2 style={{ marginTop: rows.length ? 12 : 0 }}>{PROPOSE_TITLE}</h2>
          <p className="muted small">{PROPOSE_INTRO}</p>
          <label htmlFor="proposal-title">Was wünschst du dir?</label>
          <input id="proposal-title" type="text" maxLength={60} required value={title} onChange={(e) => setTitle(e.target.value)} placeholder="z. B. Ein neues Buch" />
          <label htmlFor="proposal-emoji">Emoji <span className="hint-label">(optional)</span></label>
          <input id="proposal-emoji" type="text" maxLength={8} value={emoji} onChange={(e) => setEmoji(e.target.value)} style={{ width: 80 }} />
          <label htmlFor="proposal-note">Notiz oder Link <span className="hint-label">(optional)</span></label>
          <input id="proposal-note" type="text" maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} />
          <label htmlFor="proposal-stars">Wie viel {AURA} fändest du fair? <span className="hint-label">(optional)</span></label>
          <input id="proposal-stars" type="text" inputMode="numeric" value={stars} onChange={(e) => setStars(e.target.value)} style={{ width: 120 }} />
          {error && <p className="error" role="alert">{error}</p>}
          <div className="row" style={{ marginTop: 10, gap: 8 }}>
            <button type="submit" disabled={busy || !title.trim()}>{busy ? "Speichert …" : PROPOSE_SUBMIT}</button>
            <button type="button" className="secondary" onClick={() => { setOpen(false); setError(""); }}>Abbrechen</button>
          </div>
        </form>
      )}
    </section>
  );
}
