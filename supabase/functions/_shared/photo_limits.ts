// Foto-Grenzen pro Zweck (docs/DECISIONS.md 110): Stoff-Fotos der Einheit, Rechenweg-Fotos und Notizblock je
// Aufgabe und Versuch werden getrennt gezählt. Reine Funktionen, getestet in photo_limits_test.ts.

export type PhotoKind = "material" | "solution" | "scratch";

export interface PhotoPurpose {
  kind: PhotoKind;
  /** Versuch (1 oder 2) bzw. bei alten Rechenweg-Fotos die Runde */
  round: number | null;
  /** Aufgabe; null bei Stoff-Fotos und alten Rechenweg-Fotos (pro Runde) */
  taskIdx: number | null;
}

/** Technische Obergrenzen (keine sichtbare Grenze für Stoff-Fotos, siehe upload_url.ts). */
export const LIMITS: Record<PhotoKind, number> = { material: 20, solution: 4, scratch: 3 };

/** Dateiname-Präfix im Ordner der Einheit; je Zweck eindeutig („solution-t1-“ passt nicht auf „solution-t10-“). */
export function photoPrefix(p: PhotoPurpose): string {
  if (p.kind === "material") return "material-";
  if (p.taskIdx === null) return `solution-r${p.round}-`;
  return `${p.kind}-t${p.taskIdx}-a${p.round}-`;
}

/** Fehlermeldung mit der tatsächlichen Zahl, oder null, wenn noch Platz ist. */
export function limitMessage(p: PhotoPurpose, confirmed: number): string | null {
  const max = LIMITS[p.kind];
  if (confirmed < max) return null;
  if (p.kind === "material") return `Du hast schon ${confirmed} Fotos vom Stoff – mehr als ${max} gehen nicht. Mach mit den Fotos weiter, die du schon hast.`;
  if (p.kind === "scratch") return `Der Notizblock zu dieser Aufgabe ist schon ${confirmed}-mal gespeichert – das reicht.`;
  return `Zu ${p.taskIdx ? `Aufgabe ${p.taskIdx}` : "diesem Versuch"} hast du schon ${confirmed} Fotos vom Rechenweg – mehr als ${max} gehen nicht.`;
}

/** Zweck aus der Anfrage lesen; null = ungültig. */
export function parsePurpose(body: Record<string, unknown>): PhotoPurpose | null {
  const kind = body.kind;
  if (kind === "material") return { kind, round: null, taskIdx: null };
  if (kind !== "solution" && kind !== "scratch") return null;
  const round = Number(body.round);
  if (round !== 1 && round !== 2 && round !== 3) return null;
  const raw = body.task_idx;
  // alte Rechenweg-Fotos pro Runde (ohne Aufgabe) gab es nur für Runde 1 und 2; pro Aufgabe bis zu 3 Versuche
  if (raw === undefined || raw === null) return kind === "solution" && round !== 3 ? { kind, round, taskIdx: null } : null;
  const taskIdx = Number(raw);
  if (!Number.isInteger(taskIdx) || taskIdx < 1 || taskIdx > 20) return null;
  return { kind, round, taskIdx };
}
