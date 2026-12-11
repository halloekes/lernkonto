// Hinweis beim Öffnen: ein vorgeschlagener Wunsch wurde freigegeben (docs/DECISIONS.md 120 ff.).
import { useState } from "react";
import { supabase } from "../lib/supabase";
import { PROPOSAL_NOTE_OK, proposalApprovedNote } from "../lib/wording";

export interface WishNewsItem { id: string; title: string; emoji: string | null; stars: number }

export function WishNews({ items }: { items: WishNewsItem[] }) {
  const [hidden, setHidden] = useState(false);
  if (hidden) return null;
  function seen() {
    setHidden(true);
    // Abfragen von supabase-js laufen erst mit then/await los
    supabase.rpc("mark_proposals_seen").then(() => undefined);
  }
  return (
    <section className="card aura-notes" aria-label="Neuer Wunsch auf der Liste" data-testid="wish-news">
      {items.map((w) => (
        <p key={w.id} style={{ margin: "0 0 6px" }}>
          {w.emoji ? <span aria-hidden="true">{w.emoji} </span> : "🎁 "}<strong>{proposalApprovedNote(w.title, w.stars)}</strong>
        </p>
      ))}
      <button type="button" className="secondary" onClick={seen}>{PROPOSAL_NOTE_OK}</button>
    </section>
  );
}
