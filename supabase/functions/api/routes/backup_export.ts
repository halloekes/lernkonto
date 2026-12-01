// Backup-Schnittstelle für den nächtlichen GitHub-Job (SPEC 4.1).
// Kein Nutzer-JWT: geschützt durch ein eigenes Backup-Token (Hash in private.backup_tokens).
//   POST {action:"dump"}                    → JSON aller Tabellen (inkl. auth.users-Grunddaten)
//   POST {action:"photo_urls", paths:[…]}   → kurzlebige signierte Download-URLs
//   POST {action:"report", …}               → Ergebniszeile in backup_runs (Anzeige im Elternbereich)
import { db } from "../../_shared/db.ts";
import { HttpError, json, str } from "../../_shared/http.ts";
import { sha256Hex } from "../../_shared/jpeg.ts";

export default async function handler(req: Request, body: Record<string, unknown>): Promise<Response> {
  const token = req.headers.get("x-backup-token") ?? "";
  if (token.length < 32) throw new HttpError(401, "unauthorized");
  const { data: valid, error: vErr } = await db().rpc("check_backup_token", { p_hash: await sha256Hex(new TextEncoder().encode(token)) });
  if (vErr) throw new HttpError(500, "backup check failed", vErr.message);
  if (!valid) throw new HttpError(401, "unauthorized");

  const action = str(body, "action");

  if (action === "dump") {
    const { data, error } = await db().rpc("backup_dump");
    if (error) throw new HttpError(500, "dump failed", error.message);
    return json(data);
  }

  if (action === "photo_urls") {
    const paths = Array.isArray(body.paths) ? (body.paths as unknown[]).filter((p): p is string => typeof p === "string").slice(0, 200) : [];
    if (!paths.length) return json({ urls: [] });
    const { data, error } = await db().storage.from("photos").createSignedUrls(paths, 600);
    if (error) throw new HttpError(500, "sign failed", error.message);
    return json({ urls: (data ?? []).map((d) => ({ path: d.path, url: d.signedUrl, error: d.error })) });
  }

  if (action === "report") {
    const row = {
      started_at: typeof body.started_at === "string" ? body.started_at : new Date().toISOString(),
      finished_at: new Date().toISOString(),
      ok: body.ok === true,
      table_rows: Number(body.table_rows) || 0,
      photo_count: Number(body.photo_count) || 0,
      photo_bytes: Number(body.photo_bytes) || 0,
      // Größe des Sicherungs-Repos laut GitHub (Bytes); fehlt sie, bleibt das Feld leer
      repo_bytes: typeof body.repo_bytes === "number" && Number.isSafeInteger(body.repo_bytes) && body.repo_bytes >= 0 ? body.repo_bytes : null,
      restore_ok: typeof body.restore_ok === "boolean" ? body.restore_ok : null,
      details: typeof body.details === "string" ? body.details.slice(0, 2000) : null,
    };
    const { error } = await db().from("backup_runs").insert(row);
    if (error) throw new HttpError(500, "report failed", error.message);
    return json({ ok: true });
  }

  throw new HttpError(400, "unknown action");
}
