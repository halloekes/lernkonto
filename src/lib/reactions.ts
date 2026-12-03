// Reaktionen der Eltern (SPEC-belohnungen 4): feste Auswahl und der Satz fürs Kind.
export const REACTION_EMOJIS = ["💪", "⭐", "🎉", "👏", "❤️", "🤓"] as const;

/** Satz fürs Kind, z. B. „Elternteil A findet deine Mathematik-Einheit 💪“. */
export function reactionLine(r: { parent_name: string; subject: string; emoji: string }): string {
  return `${r.parent_name} findet deine ${r.subject}-Einheit ${r.emoji}`;
}
