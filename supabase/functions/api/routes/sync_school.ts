// Schul-Abgleich (SPEC 6.1). Aufruf durch pg_cron (Header x-cron-token, Token im Vault) für alle
// verbundenen Kinder oder durch einen Elternteil („Jetzt abgleichen“) für die eigene Familie.
import { db, requireParent } from "../../_shared/db.ts";
import { HttpError, json } from "../../_shared/http.ts";
import { type LinkRow, syncLinks } from "../../_shared/schoolsync.ts";

const LINK_COLUMNS = "id, child_id, vault_secret_id, external_student_id, status";

export default async function handler(req: Request, _body: Record<string, unknown>): Promise<Response> {
  const cronToken = req.headers.get("x-cron-token");
  if (cronToken) {
    const { data: ok, error } = await db().rpc("check_school_cron_token", { p_token: cronToken });
    if (error || ok !== true) throw new HttpError(403, "Nicht erlaubt.");
    const { data: links } = await db().from("school_links").select(LINK_COLUMNS).eq("provider", "beste_schule").neq("status", "disabled");
    const results = await syncLinks((links ?? []) as LinkRow[]);
    return json({ synced: results.length, ok: results.filter((r) => r.ok).length });
  }

  const caller = await requireParent(req);
  const { data: kids } = await db().from("profiles").select("id").eq("family_id", caller.profile.family_id).eq("role", "child");
  const ids = (kids ?? []).map((k) => k.id);
  if (!ids.length) return json({ results: [] });
  const { data: links } = await db().from("school_links").select(LINK_COLUMNS).eq("provider", "beste_schule").neq("status", "disabled").in("child_id", ids);
  return json({ results: await syncLinks((links ?? []) as LinkRow[]) });
}
