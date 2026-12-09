// Aura-Verlauf des Kindes (docs/DECISIONS.md 113): die letzten Buchungen, Nachträge der Eltern mit Name und Grund.
// Liest über my_aura_history (nur eigene Buchungen, nur mit Aura Farming).
import { useEffect, useState } from "react";
import { supabase } from "../lib/supabase";
import { shortDate } from "../lib/format";
import { AURA, AURA_HISTORY_TITLE, AURA_KIND_LABEL, manualLine } from "../lib/wording";

interface Row { id: string; date: string; stars: number; kind: string; reason: string | null; by_name: string | null }

export function historyLine(r: Row): string {
  if (r.kind === "manual") return manualLine(r.stars, r.by_name ?? "", r.reason ?? "");
  const sign = r.stars > 0 ? "+" : r.stars < 0 ? "−" : "";
  return `${sign}${Math.abs(r.stars)} ${AURA} – ${AURA_KIND_LABEL[r.kind] ?? r.kind}`;
}

export function AuraHistory() {
  const [rows, setRows] = useState<Row[] | null>(null);
  useEffect(() => {
    supabase.rpc("my_aura_history", { p_limit: 30 }).then(({ data }) => setRows((data ?? []) as Row[]));
  }, []);
  if (!rows?.length) return null;
  return (
    <section className="card" aria-label={AURA_HISTORY_TITLE} data-testid="aura-history">
      <h2 style={{ marginTop: 0 }}>{AURA_HISTORY_TITLE}</h2>
      <ul className="plain">
        {rows.map((r) => (
          <li key={r.id} data-kind={r.kind} style={{ padding: "4px 0", borderBottom: "1px solid var(--line)" }}>
            {historyLine(r)} <span className="small muted">· {shortDate(r.date)}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}
