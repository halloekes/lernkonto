// „Mein Look“ (SPEC-belohnungen 7): Farbschema und Profil-Emoji des Kindes. Farbschemata werden über die
// Stufen freigeschaltet (Anzahl abgeschlossener Einheiten), unabhängig davon, ob Sterne an sind.
import { db, requireChild } from "../../_shared/db.ts";
import { HttpError, json } from "../../_shared/http.ts";
import { levelFor } from "../../_shared/progress.ts";
import { AVATARS, THEME_UNLOCK, themeAllowed } from "../../_shared/look.ts";

export default async function handler(req: Request, body: Record<string, unknown>): Promise<Response> {
  const caller = await requireChild(req);
  const patch: { theme?: string; avatar?: string | null } = {};

  if (body.theme !== undefined) {
    const theme = String(body.theme);
    if (!(theme in THEME_UNLOCK)) throw new HttpError(400, "Dieses Farbschema gibt es nicht.");
    const { count, error } = await db().from("sessions").select("id", { count: "exact", head: true })
      .eq("child_id", caller.userId).eq("status", "completed");
    if (error) throw new HttpError(500, "Deine Stufe konnte nicht geladen werden.", error.message);
    const level = levelFor(count ?? 0).level;
    if (!themeAllowed(theme, level)) throw new HttpError(403, `Dieses Farbschema gibt es ab Stufe ${THEME_UNLOCK[theme]}.`);
    patch.theme = theme;
  }
  if (body.avatar !== undefined) {
    if (body.avatar !== null && !AVATARS.includes(String(body.avatar))) throw new HttpError(400, "Dieses Symbol gibt es nicht.");
    patch.avatar = body.avatar === null ? null : String(body.avatar);
  }
  if (!Object.keys(patch).length) throw new HttpError(400, "Die Anfrage war ungültig.");

  const { error } = await db().from("profiles").update(patch).eq("id", caller.userId);
  if (error) throw new HttpError(500, "Speichern hat nicht geklappt.", error.message);
  return json({ ok: true, ...patch });
}
