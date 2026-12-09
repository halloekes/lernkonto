// Kleiner Hinweis beim Öffnen: Eltern haben Aura nachgetragen (docs/DECISIONS.md 113). „Super, danke!“ markiert
// die Hinweise als gesehen (mark_aura_seen); im Aura-Verlauf bleiben die Buchungen sichtbar.
import { useState } from "react";
import { supabase } from "../lib/supabase";
import { shortDate } from "../lib/format";
import { AURA_ICON, MANUAL_NOTE_OK, manualLine } from "../lib/wording";

export interface AuraNote { id: string; date: string; stars: number; reason: string; by: string }

export function AuraNotes({ notes }: { notes: AuraNote[] }) {
  const [hidden, setHidden] = useState(false);
  function seen() {
    setHidden(true);
    // Abfragen von supabase-js laufen erst mit then/await los
    supabase.rpc("mark_aura_seen").then(() => undefined);
  }
  if (hidden) return null;
  return (
    <section className="card aura-notes" aria-label="Nachgetragene Aura" data-testid="aura-notes">
      {notes.map((n) => (
        <p key={n.id} style={{ margin: "0 0 6px" }}>
          <span aria-hidden="true">{AURA_ICON} </span>
          <strong>{manualLine(n.stars, n.by, n.reason)}</strong> <span className="muted small">({shortDate(n.date)})</span>
        </p>
      ))}
      <button type="button" className="secondary" onClick={seen}>{MANUAL_NOTE_OK}</button>
    </section>
  );
}
