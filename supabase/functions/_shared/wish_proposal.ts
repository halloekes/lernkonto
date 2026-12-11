// Wunschvorschläge der Kinder (docs/DECISIONS.md 120 ff.). Reine Prüfregeln, getestet in wish_proposal_test.ts.
import { PROPOSAL_NOTE_LONG, PROPOSAL_STARS_BAD, PROPOSAL_TITLE_BAD } from "./wording.ts";

export const MAX_OPEN_PROPOSALS = 5;

export interface ProposalInput { title: string; emoji: string | null; note: string | null; stars: number | null }

/** Titel 1–60 Zeichen (Pflicht), Emoji bis 16 Zeichen, Notiz/Link bis 300, Aura-Vorschlag 1–10000 (optional). */
export function parseProposal(body: Record<string, unknown>): ProposalInput | { error: string } {
  const title = typeof body.title === "string" ? body.title.trim() : "";
  if (title.length < 1 || title.length > 60) return { error: PROPOSAL_TITLE_BAD };
  const emojiRaw = typeof body.emoji === "string" ? body.emoji.trim() : "";
  const emoji = emojiRaw ? [...emojiRaw].slice(0, 4).join("").slice(0, 16) : null;
  const noteRaw = typeof body.note === "string" ? body.note.trim() : "";
  if (noteRaw.length > 300) return { error: PROPOSAL_NOTE_LONG };
  let stars: number | null = null;
  if (body.stars !== undefined && body.stars !== null && body.stars !== "") {
    const n = Number(body.stars);
    if (!Number.isInteger(n) || n < 1 || n > 10000) return { error: PROPOSAL_STARS_BAD };
    stars = n;
  }
  return { title, emoji, note: noteRaw || null, stars };
}
