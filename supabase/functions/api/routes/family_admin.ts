// Konten verwalten. Ersteinrichtung (Familie + erstes Elternkonto) nur mit Einmal-Code.
// Kinder- und weitere Elternkonten legt ein Elternteil an. Keine E-Mails nötig (email_confirm=true).
// Jedes Elternteil kann sein eigenes Passwort ändern (mit dem bisherigen Passwort).
import { db, managesChild, requireParent } from "../../_shared/db.ts";
import { HttpError, json, str, uuid } from "../../_shared/http.ts";
import { sha256Hex } from "../../_shared/jpeg.ts";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function email(body: Record<string, unknown>): string {
  const e = str(body, "email", { max: 200 }).toLowerCase();
  if (!EMAIL_RE.test(e)) throw new HttpError(400, "Die E-Mail-Adresse sieht nicht richtig aus.");
  return e;
}
function password(body: Record<string, unknown>): string {
  const p = body.password;
  if (typeof p !== "string" || p.length < 8 || p.length > 72) throw new HttpError(400, "Das Passwort braucht mindestens 8 Zeichen.");
  return p;
}

async function createAuthUser(mail: string, pw: string): Promise<string> {
  const { data, error } = await db().auth.admin.createUser({ email: mail, password: pw, email_confirm: true });
  if (error || !data.user) {
    if (error?.message?.toLowerCase().includes("already")) throw new HttpError(409, "Diese E-Mail-Adresse ist schon vergeben.");
    throw new HttpError(500, "Das Konto konnte nicht angelegt werden.", error?.message);
  }
  return data.user.id;
}

export default async function handler(req: Request, body: Record<string, unknown>): Promise<Response> {
  const action = str(body, "action");

  if (action === "bootstrap") {
    const code = str(body, "setup_code", { min: 6, max: 100 });
    const familyName = str(body, "family_name", { min: 1, max: 60 });
    const displayName = str(body, "display_name", { min: 1, max: 60 });
    const mail = email(body);
    const pw = password(body);

    const { data: claimed, error: cErr } = await db().rpc("claim_setup_code", { p_hash: await sha256Hex(new TextEncoder().encode(code)) });
    if (cErr) throw new HttpError(500, "Die Einrichtung ist gerade nicht möglich.", cErr.message);
    if (!claimed) throw new HttpError(403, "Der Einrichtungscode stimmt nicht oder wurde schon benutzt.");

    const userId = await createAuthUser(mail, pw);
    const { data: fam, error: fErr } = await db().from("families").insert({ name: familyName }).select("id").single();
    if (fErr || !fam) throw new HttpError(500, "Die Familie konnte nicht angelegt werden.", fErr?.message);
    const { error: sErr } = await db().from("family_settings").insert({ family_id: fam.id });
    if (sErr) throw new HttpError(500, "Die Einstellungen konnten nicht angelegt werden.", sErr.message);
    const { error: pErr } = await db().from("profiles").insert({
      id: userId, family_id: fam.id, role: "parent", display_name: displayName, login_email: mail, is_owner: true,
    });
    if (pErr) throw new HttpError(500, "Das Profil konnte nicht angelegt werden.", pErr.message);
    return json({ ok: true });
  }

  const caller = await requireParent(req);

  if (action === "create_child" || action === "create_parent") {
    const displayName = str(body, "display_name", { min: 1, max: 60 });
    const mail = email(body);
    const pw = password(body);
    let grade: number | null = null;
    if (action === "create_child") {
      grade = Number(body.grade);
      if (!Number.isInteger(grade) || grade < 1 || grade > 13) throw new HttpError(400, "Bitte gib eine Klasse zwischen 1 und 13 an.");
    }
    const userId = await createAuthUser(mail, pw);
    const { error } = await db().from("profiles").insert({
      id: userId,
      family_id: caller.profile.family_id,
      role: action === "create_child" ? "child" : "parent",
      display_name: displayName,
      grade,
      login_email: mail,
    });
    if (error) throw new HttpError(500, "Das Profil konnte nicht angelegt werden.", error.message);
    return json({ ok: true, id: userId });
  }

  if (action === "set_password") {
    const childId = uuid(body, "child_id");
    const pw = password(body);
    const { data: child } = await db().from("profiles").select("family_id, role").eq("id", childId).maybeSingle();
    if (!child || child.family_id !== caller.profile.family_id || child.role !== "child") {
      throw new HttpError(404, "Dieses Kind gibt es nicht.");
    }
    if (!(await managesChild(caller.userId, childId))) throw new HttpError(403, "Dieses Kind verwaltest du nicht.");
    const { error } = await db().auth.admin.updateUserById(childId, { password: pw });
    if (error) throw new HttpError(500, "Das Passwort konnte nicht geändert werden.", error.message);
    return json({ ok: true });
  }

  // Zuordnung „verwaltet“ pflegen: nur der Owner (SPEC-belohnungen 1). Entziehen = active false, nichts wird gelöscht.
  if (action === "set_manager") {
    if (!caller.profile.is_owner) throw new HttpError(403, "Die Zuordnung darf nur das Hauptkonto der Familie ändern.");
    const childId = uuid(body, "child_id");
    const parentId = uuid(body, "parent_id");
    if (typeof body.manages !== "boolean") throw new HttpError(400, "Die Anfrage war ungültig.", "manages");
    const { data: people } = await db().from("profiles").select("id, family_id, role").in("id", [childId, parentId]);
    const child = people?.find((p) => p.id === childId && p.role === "child");
    const parent = people?.find((p) => p.id === parentId && p.role === "parent");
    if (!child || !parent || child.family_id !== caller.profile.family_id || parent.family_id !== caller.profile.family_id) {
      throw new HttpError(404, "Dieses Konto gibt es nicht.");
    }
    if (parentId === caller.userId && !body.manages) throw new HttpError(400, "Das Hauptkonto verwaltet immer alle Kinder.");
    const { error } = await db().from("child_managers")
      .upsert({ child_id: childId, parent_id: parentId, active: body.manages }, { onConflict: "child_id,parent_id" });
    if (error) throw new HttpError(500, "Die Zuordnung konnte nicht gespeichert werden.", error.message);
    return json({ ok: true });
  }

  // Eigenes Passwort ändern (Elternkonto): altes Passwort prüfen, dann neues setzen.
  if (action === "change_own_password") {
    const oldPw = body.old_password;
    if (typeof oldPw !== "string" || !oldPw.length || oldPw.length > 72) throw new HttpError(400, "Bitte gib dein bisheriges Passwort ein.");
    const pw = password(body);
    if (pw === oldPw) throw new HttpError(400, "Das neue Passwort muss sich vom bisherigen unterscheiden.");
    const { data: ok, error: checkErr } = await db().rpc("check_own_password", { p_user: caller.userId, p_password: oldPw });
    if (checkErr) throw new HttpError(500, "Das Passwort konnte nicht geprüft werden.", checkErr.message);
    if (ok !== true) throw new HttpError(403, "Das bisherige Passwort stimmt nicht.");
    const { error } = await db().auth.admin.updateUserById(caller.userId, { password: pw });
    if (error) throw new HttpError(500, "Das Passwort konnte nicht geändert werden.", error.message);
    return json({ ok: true });
  }

  throw new HttpError(400, "Unbekannte Aktion.");
}
