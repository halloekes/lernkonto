// Blitzrunde (SPEC-belohnungen 5). blitz_start: 5 eigene alte Aufgaben als Multiple Choice (MODEL_QUICK
// erzeugt kurze richtige und drei falsche Antworten). Die richtige Option geht an den Client, weil hier
// nichts Wertvolles hängt. blitz_finish: Server zählt selbst, speichert, bucht bei Sternen einmal pro Tag.
import { db, loadChildSettings, loadSettings, requireChild } from "../../_shared/db.ts";
import { HttpError, json, uuid } from "../../_shared/http.ts";
import { callJson, checkDailyLimit, systemPrompt } from "../../_shared/ai.ts";
import { berlinToday } from "../../_shared/dates.ts";
import { BLITZ_SIZE, buildQuestion, countCorrect, loadBlitzMaterial, pickTasks, type BlitzQuestion } from "../../_shared/blitz.ts";
import { starStatus } from "../../_shared/stars.ts";
import { AURA } from "../../_shared/wording.ts";

const SCHEMA = {
  type: "object",
  properties: {
    fragen: {
      type: "array",
      items: {
        type: "object",
        properties: {
          nr: { type: "integer" },
          richtig: { type: "string", description: "die Musterlösung, auf das Wesentliche gekürzt (höchstens 8 Wörter)" },
          falsch: { type: "array", items: { type: "string" }, description: "genau drei plausible, aber falsche Antworten, gleich kurz" },
        },
        required: ["nr", "richtig", "falsch"],
        additionalProperties: false,
      },
    },
  },
  required: ["fragen"],
  additionalProperties: false,
};

export async function blitzStart(req: Request, _body: Record<string, unknown>): Promise<Response> {
  const caller = await requireChild(req);
  const settings = await loadSettings(caller.profile.family_id);
  const today = berlinToday();
  const material = await loadBlitzMaterial(caller.userId, today);
  if (material.length < BLITZ_SIZE) throw new HttpError(409, "Für eine Blitzrunde brauchst du noch ein paar Einheiten mehr.");
  await checkDailyLimit(caller.userId, settings);

  const picked = pickTasks(material);
  const rules = `Mach aus jeder Aufgabe eine Multiple-Choice-Frage.
„richtig“: die Musterlösung, gekürzt auf das Wesentliche (höchstens 8 Wörter), inhaltlich unverändert. Ist die Musterlösung ein Lösungsweg in Schritten, nimm nur das Ergebnis.
„falsch“: genau drei plausible, aber eindeutig falsche Antworten im gleichen Stil und gleich kurz (typische Fehler von Kindern).
Keine Erklärungen, nichts anderes.`;
  const result = await callJson<{ fragen: { nr: number; richtig: string; falsch: string[] }[] }>({
    caller,
    sessionId: null,
    purpose: "blitz",
    kind: "quick",
    system: systemPrompt(caller.profile.grade, rules, settings.school_state),
    messages: [{
      role: "user",
      content: picked.map((t, i) => `Aufgabe ${i + 1}: ${t.question}\nMusterlösung: ${t.solution}`).join("\n\n"),
    }],
    schema: SCHEMA,
    maxTokens: 1500,
    effort: "low",
    validate: (v) => {
      const o = v as { fragen?: unknown };
      if (!Array.isArray(o?.fragen)) return null;
      return { fragen: o.fragen as { nr: number; richtig: string; falsch: string[] }[] };
    },
  });

  const questions: BlitzQuestion[] = [];
  picked.forEach((t, i) => {
    const f = result.fragen.find((x) => x.nr === i + 1);
    const q = f && Array.isArray(f.falsch) && typeof f.richtig === "string" ? buildQuestion(t, f.richtig, f.falsch) : null;
    if (q) questions.push(q);
  });
  if (questions.length < 3) throw new HttpError(502, "Die Blitzrunde konnte gerade nicht vorbereitet werden. Versuch es gleich noch einmal.");

  const { data: run, error } = await db().from("blitz_runs").insert({
    child_id: caller.userId, date: today, total: questions.length,
    task_ids: questions.map((q) => q.task_id), questions,
  }).select("id").single();
  if (error || !run) throw new HttpError(500, "Die Blitzrunde konnte nicht gestartet werden.", error?.message);

  return json({ run_id: run.id, seconds: 60, questions: questions.map(({ question, options, correct }) => ({ question, options, correct })) });
}

export async function blitzFinish(req: Request, body: Record<string, unknown>): Promise<Response> {
  const caller = await requireChild(req);
  const runId = uuid(body, "run_id");
  const { data: run, error } = await db().from("blitz_runs").select("id, child_id, date, questions, finished_at, correct, total").eq("id", runId).maybeSingle();
  if (error) throw new HttpError(500, "Die Blitzrunde konnte nicht geladen werden.", error.message);
  if (!run || run.child_id !== caller.userId) throw new HttpError(404, "Diese Blitzrunde gibt es nicht.");

  // bisheriger Rekord (ohne diese Runde)
  const { data: prev } = await db().from("blitz_runs").select("correct").eq("child_id", caller.userId)
    .not("finished_at", "is", null).neq("id", runId);
  const best = (prev ?? []).length ? Math.max(...(prev ?? []).map((r) => r.correct ?? 0)) : null;

  let correct = run.correct as number | null;
  if (!run.finished_at) {
    const answers = Array.isArray(body.answers) ? (body.answers as unknown[]).slice(0, run.total).map((a) => (Number.isInteger(a) ? a : null)) : [];
    correct = countCorrect(run.questions as { correct: number }[], answers);
    const { error: upErr } = await db().from("blitz_runs")
      .update({ finished_at: new Date().toISOString(), correct, answers }).eq("id", runId).is("finished_at", null);
    if (upErr) throw new HttpError(500, "Das Ergebnis konnte nicht gespeichert werden.", upErr.message);
  }

  const opts = await loadChildSettings(caller.userId);
  let stars: Record<string, unknown> = {};
  if (opts.stars_enabled) {
    const settings = await loadSettings(caller.profile.family_id);
    const { data: booked, error: bErr } = await db().rpc("book_blitz_stars", {
      p_child: caller.userId, p_date: run.date, p_stars: (correct ?? 0) * settings.stars_blitz_per_correct,
    });
    if (bErr) throw new HttpError(500, `Die ${AURA} konnte nicht gebucht werden.`, bErr.message);
    stars = { stars: { ...(await starStatus(caller.userId)), credited: { blitz: booked as number } } };
  }

  return json({
    correct,
    total: run.total,
    best_before: best,
    new_record: best === null || (correct ?? 0) > best,
    ...stars,
  });
}
