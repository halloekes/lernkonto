// E-Mail an die Eltern (docs/DECISIONS.md 94 ff.): sofort, wenn ein Kind nach drei Erklärungen an die Eltern
// weitergegeben wird oder die KI Anzeichen von Belastung bemerkt. Versand über die HTTPS-API von Brevo
// (POST /v3/smtp/email, Header „api-key“). Schlüssel und Absender nur als Supabase-Secrets:
// BREVO_API_KEY, NOTIFY_FROM_EMAIL (bei Brevo bestätigte Absender-Adresse). Empfänger stehen in notify_recipients.
// Eine Benachrichtigung darf nie die Antwort ans Kind verhindern: Fehler werden protokolliert, nicht geworfen.
// In Logs und Protokoll stehen nie Adressen oder Texte des Kindes.
import { db } from "./db.ts";

export const APP_URL_DEFAULT = "https://halloekes.github.io/lernkonto/";

export interface Mail {
  subject: string;
  text: string;
  html: string;
}

function esc(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

function html(lines: string[], link: string, linkText: string): string {
  return `<div style="font-family:system-ui,sans-serif;font-size:16px;line-height:1.5;color:#1f2430">${lines.map((l) => `<p>${esc(l)}</p>`).join("")}<p><a href="${esc(link)}">${esc(linkText)}</a></p><p style="color:#5b6272;font-size:13px">Diese Nachricht kommt von Sigma Brain. Empfänger änderst du in der App unter Einstellungen → Optionen pro Kind.</p></div>`;
}

export function unitLink(appUrl: string, sessionId: string): string {
  return `${appUrl.replace(/\/?$/, "/")}#/eltern/einheiten/${sessionId}`;
}

/** Nach drei Erklärungen an die Eltern weitergegeben. */
export function parentsMail(o: { child: string; subject: string; topic: string; link: string }): Mail {
  const what = o.topic ? `${o.subject}: ${o.topic}` : o.subject;
  const lines = [
    `${o.child} kommt bei ${what} gerade nicht weiter – bitte mit ${o.child} anschauen.`,
    `Die App hat es dreimal ausführlich erklärt, jedes Mal anders. Es hat noch nicht geklickt; das ist kein Drama. Mit dir zusammen klappt es bestimmt.`,
    `In der Einheit siehst du die Aufgabe, alle Erklärungen und die Antworten.`,
  ];
  return {
    subject: `Sigma Brain: ${o.child} – ${what} bitte gemeinsam anschauen`,
    text: `${lines.join("\n\n")}\n\nZur Einheit: ${o.link}`,
    html: html(lines, o.link, "Zur Einheit"),
  };
}

/** Die KI hat Anzeichen von Belastung bemerkt. Bewusst ohne Inhalte des Kindes. */
export function sorgeMail(o: { child: string; subject: string; link: string }): Mail {
  const lines = [
    `In einer Lerneinheit (${o.subject}) hat die KI bei ${o.child} Anzeichen bemerkt, dass es ${o.child} gerade nicht gut gehen könnte.`,
    `Das kann auch ein Missverständnis sein. Bitte schau dir die Einheit an und sprich in Ruhe mit ${o.child}.`,
  ];
  return {
    subject: `Sigma Brain: Bitte schau bei ${o.child} vorbei`,
    text: `${lines.join("\n\n")}\n\nZur Einheit: ${o.link}`,
    html: html(lines, o.link, "Zur Einheit"),
  };
}

/** Eingabe „a@x.de, b@y.de“ → gültige Adressen (klein, ohne Dubletten) und ungültige Teile. */
export function parseEmails(input: string): { emails: string[]; invalid: string[] } {
  const parts = input.split(/[\s,;]+/).map((p) => p.trim()).filter(Boolean);
  const emails: string[] = [];
  const invalid: string[] = [];
  for (const p of parts) {
    if (/^[^@\s,;<>]+@[^@\s,;<>]+\.[^@\s,;<>]+$/.test(p) && p.length <= 254) {
      const e = p.toLowerCase();
      if (!emails.includes(e)) emails.push(e);
    } else invalid.push(p);
  }
  return { emails, invalid };
}

/** Empfänger: Login-Adressen der Eltern, die E-Mails für das Kind eingeschaltet haben, plus weitere Adressen; klein, ohne Dubletten. */
export function recipientList(parentEmails: (string | null | undefined)[], extra: string[]): string[] {
  const out: string[] = [];
  for (const e of [...parentEmails, ...extra]) {
    const m = (e ?? "").trim().toLowerCase();
    if (m && m.includes("@") && !out.includes(m)) out.push(m);
  }
  return out;
}

/** Brevo-Anfrage (reine Funktion, getestet). */
export function brevoRequest(o: { from: string; to: string[]; mail: Mail }) {
  return {
    sender: { name: "Sigma Brain", email: o.from },
    to: o.to.map((email) => ({ email })),
    subject: o.mail.subject,
    htmlContent: o.mail.html,
    textContent: o.mail.text,
  };
}

async function logPatch(id: string, patch: Record<string, unknown>) {
  await db().from("notification_log").update(patch).eq("id", id);
}

/**
 * Benachrichtigung senden, höchstens einmal pro `dedupeKey`. Wirft nie.
 * Gibt zurück, ob eine Mail rausging (für Tests und Logs).
 */
export async function notifyParents(o: {
  kind: "parents" | "sorge";
  sessionId: string;
  dedupeKey: string;
  topic?: string;
}): Promise<boolean> {
  try {
    const { data: s } = await db().from("sessions").select("id, child_id, subject").eq("id", o.sessionId).maybeSingle();
    if (!s) return false;
    const { data: logRow } = await db().from("notification_log").insert({
      child_id: s.child_id, session_id: s.id, kind: o.kind, dedupe_key: o.dedupeKey, topic: (o.topic ?? "").slice(0, 80),
    }).select("id").maybeSingle();
    if (!logRow) return false; // schon gesendet (oder gerade in Arbeit)
    const [{ data: child }, { data: rec }, { data: optin }] = await Promise.all([
      db().from("profiles").select("display_name, nickname, family_id").eq("id", s.child_id).maybeSingle(),
      db().from("notify_recipients").select("emails").eq("child_id", s.child_id).maybeSingle(),
      db().from("notify_optin").select("parent_id").eq("child_id", s.child_id).eq("enabled", true),
    ]);
    // eingeschaltete Elternkonten: nur aktive Eltern derselben Familie, an ihre Login-Adresse
    const ids = (optin ?? []).map((o) => o.parent_id as string);
    const { data: parents } = ids.length
      ? await db().from("profiles").select("login_email").in("id", ids).eq("role", "parent").eq("active", true).eq("family_id", child?.family_id ?? "")
      : { data: [] as { login_email: string | null }[] };
    const to = recipientList((parents ?? []).map((p) => p.login_email as string | null), (rec?.emails ?? []) as string[]);
    if (!to.length) {
      await logPatch(logRow.id, { ok: false, error: "keine Empfänger (niemand hat E-Mails eingeschaltet)" });
      return false;
    }
    const key = Deno.env.get("BREVO_API_KEY");
    const from = Deno.env.get("NOTIFY_FROM_EMAIL");
    if (!key || !from) {
      await logPatch(logRow.id, { ok: false, recipients: to.length, error: "E-Mail-Versand nicht eingerichtet (BREVO_API_KEY, NOTIFY_FROM_EMAIL)" });
      console.error("notify: Versand nicht eingerichtet");
      return false;
    }
    const name = (child?.nickname as string | null)?.trim() || ((child?.display_name as string | undefined) ?? "Dein Kind").split(" ")[0];
    const link = unitLink(Deno.env.get("APP_URL") || APP_URL_DEFAULT, s.id);
    const mail = o.kind === "parents"
      ? parentsMail({ child: name, subject: s.subject, topic: o.topic ?? "", link })
      : sorgeMail({ child: name, subject: s.subject, link });
    const base = (Deno.env.get("BREVO_BASE_URL") || "https://api.brevo.com").replace(/\/$/, "");
    const res = await fetch(`${base}/v3/smtp/email`, {
      method: "POST",
      headers: { "api-key": key, "content-type": "application/json", accept: "application/json" },
      body: JSON.stringify(brevoRequest({ from, to, mail })),
      signal: AbortSignal.timeout(10000),
    });
    if (res.status === 201 || res.status === 202) {
      await logPatch(logRow.id, { ok: true, recipients: to.length, sent_at: new Date().toISOString() });
      return true;
    }
    const detail = (await res.text().catch(() => "")).slice(0, 200);
    await logPatch(logRow.id, { ok: false, recipients: to.length, error: `Brevo ${res.status}: ${detail}`.slice(0, 300) });
    console.error(`notify: Brevo ${res.status}`);
    return false;
  } catch (e) {
    console.error("notify:", e instanceof Error ? e.name : "Fehler");
    return false;
  }
}

// ---------------------------------------------------------------- Wunschvorschläge (docs/DECISIONS.md 121)

/** Neue Wunschvorschläge eines Kindes (alle offenen, gesammelt in einer Mail). */
export function wishMail(o: { child: string; titles: string[]; link: string }): Mail {
  const list = o.titles.map((t) => `„${t}“`).join(", ");
  const lines = [
    `${o.child} hat ${o.titles.length === 1 ? "einen Wunsch" : `${o.titles.length} Wünsche`} für die Wunschliste vorgeschlagen: ${list}.`,
    `Du kannst ihn in der App freigeben und den Aura-Preis festlegen – oder ablehnen, gern mit einem kurzen Satz.`,
    `Weitere Vorschläge von heute siehst du ebenfalls in der App; diese E-Mail kommt höchstens einmal am Tag.`,
  ];
  return {
    subject: `Sigma Brain: ${o.child} hat einen Wunsch vorgeschlagen`,
    text: `${lines.join("\n\n")}\n\nZu den Wünschen: ${o.link}`,
    html: html(lines, o.link, "Zu den Wünschen"),
  };
}

/**
 * E-Mail an die Eltern, die für dieses Kind „Meine E-Mails“ eingeschaltet haben – höchstens eine pro Tag und Kind
 * (dedupe über notification_log), mit allen offenen Vorschlägen. Wirft nie.
 */
export async function notifyWishProposal(childId: string, today: string): Promise<boolean> {
  try {
    const { data: logRow } = await db().from("notification_log").insert({
      child_id: childId, session_id: null, kind: "wish", dedupe_key: `wish:${childId}:${today}`, topic: "",
    }).select("id").maybeSingle();
    if (!logRow) return false; // heute schon gesendet
    const [{ data: child }, { data: optin }, { data: open }] = await Promise.all([
      db().from("profiles").select("display_name, nickname, family_id").eq("id", childId).maybeSingle(),
      db().from("notify_optin").select("parent_id").eq("child_id", childId).eq("enabled", true),
      db().from("wish_proposals").select("title").eq("child_id", childId).eq("status", "open").order("created_at"),
    ]);
    const ids = (optin ?? []).map((o) => o.parent_id as string);
    const { data: parents } = ids.length
      ? await db().from("profiles").select("login_email").in("id", ids).eq("role", "parent").eq("active", true).eq("family_id", child?.family_id ?? "")
      : { data: [] as { login_email: string | null }[] };
    // nur eingeschaltete Elternkonten (die weiteren Adressen sind für Hilfe/Sorge gedacht)
    const to = recipientList((parents ?? []).map((p) => p.login_email as string | null), []);
    if (!to.length) {
      await logPatch(logRow.id, { ok: false, error: "keine Empfänger (niemand hat E-Mails eingeschaltet)" });
      return false;
    }
    const key = Deno.env.get("BREVO_API_KEY");
    const from = Deno.env.get("NOTIFY_FROM_EMAIL");
    if (!key || !from) {
      await logPatch(logRow.id, { ok: false, recipients: to.length, error: "E-Mail-Versand nicht eingerichtet (BREVO_API_KEY, NOTIFY_FROM_EMAIL)" });
      return false;
    }
    const name = (child?.nickname as string | null)?.trim() || ((child?.display_name as string | undefined) ?? "Dein Kind").split(" ")[0];
    const link = `${(Deno.env.get("APP_URL") || APP_URL_DEFAULT).replace(/\/?$/, "/")}#/eltern/wuensche`;
    const mail = wishMail({ child: name, titles: (open ?? []).map((r) => r.title as string), link });
    const base = (Deno.env.get("BREVO_BASE_URL") || "https://api.brevo.com").replace(/\/$/, "");
    const res = await fetch(`${base}/v3/smtp/email`, {
      method: "POST",
      headers: { "api-key": key, "content-type": "application/json", accept: "application/json" },
      body: JSON.stringify(brevoRequest({ from, to, mail })),
      signal: AbortSignal.timeout(10000),
    });
    if (res.status === 201 || res.status === 202) {
      await logPatch(logRow.id, { ok: true, recipients: to.length, sent_at: new Date().toISOString() });
      return true;
    }
    await logPatch(logRow.id, { ok: false, recipients: to.length, error: `Brevo ${res.status}`.slice(0, 300) });
    return false;
  } catch (e) {
    console.error("notify/wish:", e instanceof Error ? e.name : "Fehler");
    return false;
  }
}
