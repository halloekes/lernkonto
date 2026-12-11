// Wunsch vorschlagen (Kind, nur mit Aura Farming; docs/DECISIONS.md 120 ff.). Höchstens 5 offene Vorschläge.
// Danach E-Mail an die Eltern mit eingeschalteten „Meine E-Mails“, höchstens eine pro Tag und Kind.
// Freigeben/Ablehnen machen die Eltern direkt über die SQL-Funktionen (Rechteprüfung dort).
import { db, loadChildSettings, requireChild } from "../../_shared/db.ts";
import { HttpError, json } from "../../_shared/http.ts";
import { berlinToday } from "../../_shared/dates.ts";
import { notifyWishProposal } from "../../_shared/notify.ts";
import { parseProposal } from "../../_shared/wish_proposal.ts";
import { PROPOSAL_LIMIT, PROPOSAL_SAVED, PROPOSAL_STARS_OFF } from "../../_shared/wording.ts";

export default async function handler(req: Request, body: Record<string, unknown>): Promise<Response> {
  const caller = await requireChild(req);
  const opts = await loadChildSettings(caller.userId);
  if (!opts.stars_enabled) throw new HttpError(409, PROPOSAL_STARS_OFF);
  const input = parseProposal(body);
  if ("error" in input) throw new HttpError(400, input.error);
  const { data, error } = await db().rpc("propose_wish", {
    p_child: caller.userId, p_title: input.title, p_emoji: input.emoji, p_note: input.note, p_stars: input.stars,
  });
  if (error) {
    if (error.code === "P0005") throw new HttpError(409, PROPOSAL_LIMIT);
    throw new HttpError(500, "Der Vorschlag konnte nicht gespeichert werden.", error.message);
  }
  const mailed = await notifyWishProposal(caller.userId, berlinToday());
  return json({ ok: true, id: data as string, message: PROPOSAL_SAVED, mailed });
}
