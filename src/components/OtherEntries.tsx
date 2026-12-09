// „Anders gelernt“-Einträge für die Eltern (docs/DECISIONS.md 104): „Nachhilfe – ‚Brüche multiplizieren geübt‘“.
// Eltern, die das Kind verwalten, können einen Eintrag zurücknehmen (Gegenbuchung im star_ledger, nichts wird gelöscht).
import { useState } from "react";
import { supabase } from "../lib/supabase";
import { shortDate } from "../lib/format";
import { OTHER_REVOKE, OTHER_REVOKE_CONFIRM, OTHER_REVOKED, otherLine, type OtherKind } from "../lib/wording";

export interface OtherRow {
  id: string;
  child_id: string;
  date: string;
  kind: OtherKind;
  note: string;
  status: "active" | "revoked";
}

export function OtherEntryLine({ row, canRevoke, onChanged, prefix }: {
  row: OtherRow; canRevoke: boolean; onChanged: () => void; prefix?: string;
}) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  async function revoke() {
    if (!window.confirm(OTHER_REVOKE_CONFIRM)) return;
    setBusy(true);
    const { error } = await supabase.rpc("revoke_other_learning", { p_id: row.id });
    setBusy(false);
    if (error) setErr("Das hat nicht geklappt. Bitte nochmal versuchen.");
    else onChanged();
  }
  const revoked = row.status === "revoked";
  return (
    <div className="row other-entry small" data-testid="parent-other-entry" data-status={row.status}>
      <span style={revoked ? { textDecoration: "line-through" } : undefined}>
        {prefix}{shortDate(row.date)}: {otherLine(row.kind, row.note)}
      </span>
      {revoked && <span className="muted"> ({OTHER_REVOKED})</span>}
      {!revoked && canRevoke && row.kind !== "parent_added" && (
        <button type="button" className="link" onClick={revoke} disabled={busy}>{OTHER_REVOKE}</button>
      )}
      {err && <span className="error" role="alert">{err}</span>}
    </div>
  );
}
