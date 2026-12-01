// Schulzugang verwalten (nur Eltern, SPEC 5.4/6.1).
//  preview: Token prüfen und die Kinder im beste.schule-Konto zeigen – nichts wird gespeichert.
//  link:    Token verschlüsselt im Vault ablegen, Kinder zuordnen, sofort abgleichen.
//  disable: Verbindung für ein Kind abschalten (Status, kein Löschen).
// Der Token kommt nur in diesem Request vom Browser, wird nie zurückgegeben und nie geloggt.
import { db, requireParent } from "../../_shared/db.ts";
import { HttpError, json, str, uuid } from "../../_shared/http.ts";
import { BesteSchuleError, besteSchuleClient } from "../../_shared/besteschule.ts";
import { besteSchuleBase, type LinkRow, syncLinks } from "../../_shared/schoolsync.ts";

function tokenFrom(body: Record<string, unknown>): string {
  const t = str(body, "token", { min: 20, max: 4000 }).trim();
  if (/\s/.test(t)) throw new HttpError(400, "Der Token darf keine Leerzeichen enthalten. Bitte nur den Token einfügen.");
  return t;
}

async function studentsFor(token: string) {
  try {
    return await besteSchuleClient(token, besteSchuleBase()).students();
  } catch (e) {
    if (e instanceof BesteSchuleError) throw new HttpError(e.status === 401 || e.status === 403 ? 400 : 502, e.message);
    throw e;
  }
}

export default async function handler(req: Request, body: Record<string, unknown>): Promise<Response> {
  const caller = await requireParent(req);
  const action = str(body, "action");

  const { data: kids } = await db().from("profiles").select("id, display_name").eq("family_id", caller.profile.family_id).eq("role", "child");
  const childIds = new Set((kids ?? []).map((k) => k.id));

  if (action === "preview") {
    const students = await studentsFor(tokenFrom(body));
    if (!students.length) throw new HttpError(400, "In diesem beste.schule-Konto wurden keine Schülerinnen oder Schüler gefunden.");
    // Vorschlag: gleicher Vorname wie in der App
    const norm = (s: string) => s.trim().toLowerCase();
    return json({
      students: students.map((s) => ({
        id: s.id,
        forename: s.forename,
        class_label: s.class_label,
        suggested_child_id: (kids ?? []).find((k) => norm(k.display_name) === norm(s.forename))?.id ?? null,
      })),
    });
  }

  if (action === "link") {
    const token = tokenFrom(body);
    const mapping = Array.isArray(body.mapping) ? body.mapping : [];
    const pairs = mapping.map((m) => {
      const o = (m ?? {}) as Record<string, unknown>;
      return { child_id: uuid(o, "child_id"), student_id: str(o, "student_id", { max: 40 }) };
    });
    if (!pairs.length) throw new HttpError(400, "Bitte ordne mindestens ein Kind zu.");
    if (new Set(pairs.map((p) => p.child_id)).size !== pairs.length) throw new HttpError(400, "Jedes Kind kann nur einmal zugeordnet werden.");
    for (const p of pairs) if (!childIds.has(p.child_id)) throw new HttpError(404, "Dieses Kind gibt es nicht.");

    const students = await studentsFor(token);
    for (const p of pairs) {
      if (!students.some((s) => s.id === p.student_id)) throw new HttpError(400, "Diese Zuordnung passt nicht zum beste.schule-Konto.");
    }

    const { data: secretId, error: vErr } = await db().rpc("school_secret_store", { p_token: token });
    if (vErr || !secretId) throw new HttpError(500, "Der Zugang konnte nicht sicher gespeichert werden.", vErr?.message);

    const rows = pairs.map((p) => ({
      child_id: p.child_id,
      provider: "beste_schule",
      vault_secret_id: secretId,
      external_student_id: p.student_id,
      class_label: students.find((s) => s.id === p.student_id)?.class_label ?? null,
      status: "new",
      last_error: null,
    }));
    const { data: links, error } = await db().from("school_links").upsert(rows, { onConflict: "child_id,provider" })
      .select("id, child_id, vault_secret_id, external_student_id, status");
    if (error) throw new HttpError(500, "Die Verbindung konnte nicht gespeichert werden.", error.message);
    const results = await syncLinks((links ?? []) as LinkRow[]);
    return json({ results });
  }

  if (action === "disable") {
    const childId = uuid(body, "child_id");
    if (!childIds.has(childId)) throw new HttpError(404, "Dieses Kind gibt es nicht.");
    await db().from("school_links").update({ status: "disabled" }).eq("child_id", childId).eq("provider", "beste_schule");
    return json({ ok: true });
  }

  throw new HttpError(400, "Unbekannte Aktion.");
}
