// Wunschvorschläge der Kinder im Elternbereich (docs/DECISIONS.md 120 ff.): offene Vorschläge mit „Freigeben“ (Preis
// festlegen, Vorschlag des Kindes vorausgefüllt, Titel/Emoji änderbar) oder „Ablehnen“ (optional mit Nachricht).
// Entscheiden dürfen nur Eltern, die das Kind verwalten (Prüfung in approve_/decline_wish_proposal).
import { useCallback, useEffect, useState } from "react";
import { supabase } from "../lib/supabase";
import { shortDate } from "../lib/format";
import type { Child } from "../pages/parent/Parent";
import {
  AURA, PARENT_PROPOSALS_TITLE, PROPOSAL_APPROVE, PROPOSAL_DECLINE, PROPOSAL_DECLINE_MESSAGE,
} from "../lib/wording";

interface Proposal {
  id: string; child_id: string; title: string; emoji: string | null; note: string | null; suggested_stars: number | null; created_at: string;
}

export function WishProposals({ children, onChanged, childId }: { children: Child[]; onChanged?: () => void; childId?: string }) {
  const [rows, setRows] = useState<Proposal[]>([]);
  const load = useCallback(async () => {
    let q = supabase.from("wish_proposals").select("id, child_id, title, emoji, note, suggested_stars, created_at").eq("status", "open").order("created_at");
    if (childId) q = q.eq("child_id", childId);
    const { data } = await q;
    setRows((data ?? []) as Proposal[]);
  }, [childId]);
  useEffect(() => {
    load();
  }, [load]);

  if (!rows.length) return null;
  const child = (id: string) => children.find((c) => c.id === id);
  return (
    <section className="card proposals" aria-label={PARENT_PROPOSALS_TITLE} data-testid="parent-proposals">
      <h2 style={{ marginTop: 0, fontSize: "1.05rem" }}>{PARENT_PROPOSALS_TITLE}</h2>
      {rows.map((p) => (
        <ProposalRow key={p.id} p={p} name={child(p.child_id)?.display_name ?? ""} manages={child(p.child_id)?.manages === true}
          onDone={() => { load(); onChanged?.(); }} />
      ))}
    </section>
  );
}

function ProposalRow({ p, name, manages, onDone }: { p: Proposal; name: string; manages: boolean; onDone: () => void }) {
  const [title, setTitle] = useState(p.title);
  const [emoji, setEmoji] = useState(p.emoji ?? "");
  const [stars, setStars] = useState(p.suggested_stars ? String(p.suggested_stars) : "");
  const [declining, setDeclining] = useState(false);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function approve() {
    setError("");
    const n = Number(stars);
    if (!Number.isInteger(n) || n < 1 || n > 10000) return setError(`Bitte leg einen Preis von 1 bis 10000 ${AURA} fest.`);
    if (!title.trim() || title.trim().length > 60) return setError("Der Titel hat 1 bis 60 Zeichen.");
    setBusy(true);
    const { error } = await supabase.rpc("approve_wish_proposal", { p_id: p.id, p_stars: n, p_title: title.trim(), p_emoji: emoji.trim() || null });
    setBusy(false);
    if (error) return setError("Das hat nicht geklappt.");
    onDone();
  }
  async function decline() {
    setError("");
    setBusy(true);
    const { error } = await supabase.rpc("decline_wish_proposal", { p_id: p.id, p_message: message.trim().slice(0, 200) || null });
    setBusy(false);
    if (error) return setError("Das hat nicht geklappt.");
    onDone();
  }

  return (
    <div className="proposal" data-testid="parent-proposal" style={{ padding: "8px 0", borderBottom: "1px solid var(--line)" }}>
      <div><strong>{name}</strong> schlägt vor: {p.emoji && <span aria-hidden="true">{p.emoji} </span>}<strong>{p.title}</strong>
        <span className="small muted"> · {shortDate(p.created_at.slice(0, 10))}{p.suggested_stars ? ` · Vorschlag: ${p.suggested_stars} ${AURA}` : ""}</span>
      </div>
      {p.note && <div className="small hand">„{p.note}“</div>}
      {!manages ? <p className="small muted" style={{ margin: "4px 0 0" }}>Entscheiden kann, wer {name} verwaltet.</p> : declining ? (
        <div className="row" style={{ gap: 8, marginTop: 6, flexWrap: "wrap" }}>
          <label className="sr-only" htmlFor={`msg-${p.id}`}>{PROPOSAL_DECLINE_MESSAGE}</label>
          <input id={`msg-${p.id}`} type="text" maxLength={200} placeholder={PROPOSAL_DECLINE_MESSAGE} value={message} onChange={(e) => setMessage(e.target.value)} style={{ flex: "1 1 220px" }} />
          <button type="button" className="secondary" disabled={busy} onClick={decline}>{PROPOSAL_DECLINE}</button>
          <button type="button" className="link" onClick={() => setDeclining(false)}>Abbrechen</button>
        </div>
      ) : (
        <div className="row" style={{ gap: 8, marginTop: 6, flexWrap: "wrap", alignItems: "flex-end" }}>
          <label className="small">Emoji<input type="text" value={emoji} maxLength={16} onChange={(e) => setEmoji(e.target.value)} style={{ width: 56 }} /></label>
          <label className="small" style={{ flex: "1 1 160px" }}>Titel<input type="text" value={title} maxLength={60} onChange={(e) => setTitle(e.target.value)} /></label>
          <label className="small">{AURA}<input type="text" inputMode="numeric" data-testid="proposal-stars" value={stars} onChange={(e) => setStars(e.target.value)} style={{ width: 90 }} /></label>
          <button type="button" disabled={busy} onClick={approve}>{PROPOSAL_APPROVE}</button>
          <button type="button" className="secondary" disabled={busy} onClick={() => setDeclining(true)}>{PROPOSAL_DECLINE}</button>
        </div>
      )}
      {error && <p className="error" role="alert">{error}</p>}
    </div>
  );
}
