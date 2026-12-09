// Letzte Aura-Nachträge (Elternbereich, docs/DECISIONS.md 113). Zurücknehmen nur per Gegenbuchung
// (revoke_manual_aura, nur Eltern, die das Kind verwalten). Nichts wird gelöscht.
import { useCallback, useEffect, useState } from "react";
import { supabase } from "../lib/supabase";
import { shortDate } from "../lib/format";
import { MANUAL_LIST_TITLE, MANUAL_REVOKE_CONFIRM, OTHER_REVOKE, OTHER_REVOKED, auraPlus } from "../lib/wording";
import type { Child } from "../pages/parent/Parent";

interface Row {
  id: string; child_id: string; date: string; stars: number; reason: string; other_learning_id: string | null;
  by: { display_name: string } | null;
}

export function ManualList({ children, reload = 0, limit = 10 }: { children: Child[]; reload?: number; limit?: number }) {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [revoked, setRevoked] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState("");
  const [err, setErr] = useState("");

  const load = useCallback(async () => {
    const [m, r] = await Promise.all([
      supabase.from("star_ledger").select("id, child_id, date, stars, reason, other_learning_id, by:profiles!star_ledger_created_by_fkey(display_name)")
        .eq("kind", "manual").order("created_at", { ascending: false }).limit(limit),
      supabase.from("star_ledger").select("revokes").eq("kind", "manual_revoke").order("created_at", { ascending: false }).limit(200),
    ]);
    setRows((m.data ?? []) as unknown as Row[]);
    setRevoked(new Set((r.data ?? []).map((x) => x.revokes as string)));
  }, [limit]);
  useEffect(() => {
    load();
  }, [load, reload]);

  async function revoke(id: string) {
    if (!window.confirm(MANUAL_REVOKE_CONFIRM)) return;
    setErr("");
    setBusy(id);
    const { error } = await supabase.rpc("revoke_manual_aura", { p_id: id });
    setBusy("");
    if (error) setErr("Das hat nicht geklappt. Bitte nochmal versuchen.");
    load();
  }

  if (!rows?.length) return null;
  const name = (id: string) => children.find((c) => c.id === id)?.display_name ?? "";
  const manages = (id: string) => children.find((c) => c.id === id)?.manages === true;
  return (
    <div className="manual-list" data-testid="manual-list">
      <h3>{MANUAL_LIST_TITLE}</h3>
      <ul className="plain">
        {rows.map((r) => {
          const gone = revoked.has(r.id);
          return (
            <li key={r.id} className="small" data-testid="manual-row" data-status={gone ? "revoked" : "active"} style={{ padding: "4px 0", borderBottom: "1px solid var(--line)" }}>
              <span style={gone ? { textDecoration: "line-through" } : undefined}>
                {name(r.child_id)} · {shortDate(r.date)}: <strong>{auraPlus(r.stars)}</strong> – {r.reason}
                {r.other_learning_id && " · als Lerntag gezählt"}
              </span>
              <span className="muted"> (von {r.by?.display_name ?? "?"})</span>
              {gone && <span className="muted"> ({OTHER_REVOKED})</span>}
              {!gone && manages(r.child_id) && (
                <> <button type="button" className="link" disabled={busy === r.id} onClick={() => revoke(r.id)}>{OTHER_REVOKE}</button></>
              )}
            </li>
          );
        })}
      </ul>
      {err && <p className="error" role="alert">{err}</p>}
    </div>
  );
}
