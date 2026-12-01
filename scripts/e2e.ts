// Ende-zu-Ende-Abnahmetest Phase 1 gegen das echte Projekt (nur vor echten Daten bzw. mit Testfamilie).
// Prüft: komplette Einheit inkl. KI, Gutschrift, zweite Einheit bucht nichts, Musterlösung über keine API
// lesbar, keine Fotos der Geschwisterkind lesbar, niemand kann Fotos löschen, EXIF-Fotos werden abgelehnt.
//
// Env: E2E_SETUP_CODE (Einmal-Code für die Testfamilie), E2E_PASSWORD, E2E_IMG_STOFF, E2E_IMG_WEG
// Aufruf: deno run --node-modules-dir=none -A scripts/e2e.ts
import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2.119.2";

const URL = "https://vtbwmvtkukbbenntnklz.supabase.co";
const KEY = "sb_publishable_pQJPk3TuFVi97585UfwZNw_Zt64U77m";
const API = `${URL}/functions/v1/api`;
const PW = Deno.env.get("E2E_PASSWORD")!;
const stamp = Date.now().toString(36);
const mail = (who: string) => `e2e-${who}-${stamp}@example.com`;

let passed = 0;
function check(cond: unknown, label: string) {
  if (!cond) throw new Error(`FAIL: ${label}`);
  passed++;
  console.log(`✓ ${label}`);
}

function client() {
  return createClient(URL, KEY, { auth: { persistSession: false, autoRefreshToken: false } });
}
async function login(email: string): Promise<SupabaseClient> {
  const c = client();
  const { error } = await c.auth.signInWithPassword({ email, password: PW });
  if (error) throw new Error(`Login ${email}: ${error.message}`);
  return c;
}
async function token(c: SupabaseClient) {
  return (await c.auth.getSession()).data.session!.access_token;
}
async function api(c: SupabaseClient | null, route: string, body: Record<string, unknown>) {
  const headers: Record<string, string> = { "Content-Type": "application/json", apikey: KEY };
  if (c) headers.Authorization = `Bearer ${await token(c)}`;
  const res = await fetch(`${API}/${route}`, { method: "POST", headers, body: JSON.stringify(body) });
  const text = await res.text();
  let data: Record<string, unknown> = {};
  try {
    data = JSON.parse(text);
  } catch {
    data = { raw: text };
  }
  return { status: res.status, data };
}
async function explain(c: SupabaseClient, body: Record<string, unknown>) {
  const res = await fetch(`${API}/explain`, {
    method: "POST",
    headers: { "Content-Type": "application/json", apikey: KEY, Authorization: `Bearer ${await token(c)}` },
    body: JSON.stringify(body),
  });
  const text = await res.text();
  let out = "";
  let final: Record<string, unknown> = {};
  for (const block of text.split("\n\n")) {
    const line = block.replace(/^data: /, "");
    if (!line) continue;
    const ev = JSON.parse(line);
    if (ev.t) out += ev.t;
    if (ev.done || ev.error) final = ev;
  }
  return { status: res.status, text: out, final };
}

function stripExif(b: Uint8Array): Uint8Array {
  const out: number[] = [0xff, 0xd8];
  let i = 2;
  while (i < b.length) {
    const marker = b[i + 1];
    if (marker === 0xda) {
      out.push(...b.subarray(i));
      break;
    }
    const len = (b[i + 2] << 8) | b[i + 3];
    if (marker !== 0xe1) out.push(...b.subarray(i, i + 2 + len));
    i += 2 + len;
  }
  return new Uint8Array(out);
}

async function upload(c: SupabaseClient, sessionId: string, bytes: Uint8Array, kind: string, round?: number) {
  const s = await api(c, "upload_url", { action: "sign", session_id: sessionId, kind, round });
  if (s.status !== 200) return { status: s.status, data: s.data };
  const { error } = await c.storage.from("photos").uploadToSignedUrl(s.data.path as string, s.data.token as string, new Blob([bytes], { type: "image/jpeg" }), { contentType: "image/jpeg" });
  if (error) throw new Error(`upload: ${error.message}`);
  return await api(c, "upload_url", { action: "confirm", session_id: sessionId, kind, round, path: s.data.path });
}

const t0 = Date.now();
const stoffRaw = await Deno.readFile(Deno.env.get("E2E_IMG_STOFF")!);
const wegRaw = await Deno.readFile(Deno.env.get("E2E_IMG_WEG")!);
const stoff = stripExif(stoffRaw);
const weg = stripExif(wegRaw);

// ---------------------------------------------------------------- Einrichtung
const boot = await api(null, "family_admin", {
  action: "bootstrap", setup_code: Deno.env.get("E2E_SETUP_CODE"), family_name: "E2E-Testfamilie",
  display_name: "Test-Elternteil", email: mail("eltern"), password: PW,
});
check(boot.status === 200, "Ersteinrichtung mit Einmal-Code");
const reuse = await api(null, "family_admin", {
  action: "bootstrap", setup_code: Deno.env.get("E2E_SETUP_CODE"), family_name: "X", display_name: "X", email: mail("x"), password: PW,
});
check(reuse.status === 403, "Einmal-Code ist danach verbraucht");

const parent = await login(mail("eltern"));
for (const [who, grade] of [["kind1", 8], ["kind2", 6]] as const) {
  const r = await api(parent, "family_admin", { action: "create_child", display_name: who, grade, email: mail(who), password: PW });
  check(r.status === 200, `Elternteil legt ${who} an`);
}
const kid = await login(mail("kind1"));
const sister = await login(mail("kind2"));
const notAllowed = await api(kid, "family_admin", { action: "create_child", display_name: "x", grade: 5, email: mail("y"), password: PW });
check(notAllowed.status === 403, "Kind kann keine Konten anlegen");

// ---------------------------------------------------------------- Einheit 1 (Mathematik, Pflichtfoto)
const t1 = Date.now();
const start = await api(kid, "session", {
  action: "start", subject: "Mathematik", struggle: "Ich verstehe nicht, wie man Brüche mit verschiedenen Nennern addiert.",
  notes: "Brüche addieren",
});
check(start.status === 200, "Einheit starten");
const sid = (start.data.session as { id: string }).id;

const exifUpload = await upload(kid, sid, stoffRaw, "material");
check(exifUpload.status === 422, "Foto mit EXIF wird abgelehnt");
const up = await upload(kid, sid, stoff, "material");
check(up.status === 200 && up.data.photo_id, "Stoff-Foto hochgeladen (ohne EXIF)");

const ex = await explain(kid, { session_id: sid });
check(ex.status === 200 && ex.text.length > 200 && ex.final.done, "Erklärung gestreamt");
check(!/\$|\\frac|\*\*/.test(ex.text), "Erklärung ohne LaTeX/Markdown");
const fu = await explain(kid, { session_id: sid, question: "Warum darf ich die Nenner nicht einfach addieren?" });
check(fu.status === 200 && fu.text.length > 50, "Nachfrage beantwortet");

const gen = await api(kid, "generate_tasks", { session_id: sid });
const tasks = gen.data.tasks as Record<string, unknown>[];
check(gen.status === 200 && tasks.length === 4, "4 Aufgaben erzeugt");
check(tasks.every((t) => !("solution" in t) && !("loesung" in t)), "Aufgaben ohne Musterlösung an den Client");
const gen2 = await api(kid, "generate_tasks", { session_id: sid });
check(JSON.stringify(gen2.data.tasks) === JSON.stringify(tasks), "generate_tasks ist idempotent");

// Musterlösung über keine API für das Kind lesbar
const direct = await kid.from("session_tasks").select("solution");
check(direct.error !== null, "REST: session_tasks.solution verweigert");
const star = await kid.from("session_tasks").select("*");
check(star.error !== null, "REST: select * auf session_tasks verweigert");
const viewSol = await kid.from("session_tasks_public").select("*");
check(!viewSol.error && viewSol.data!.length === 4 && viewSol.data!.every((r) => !("solution" in r)), "REST: View ohne Lösung");
const rpcSol = await kid.rpc("parent_session_tasks", { p_session: sid });
check(!rpcSol.data || (rpcSol.data as unknown[]).length === 0, "RPC parent_session_tasks liefert Kind nichts");

// Lösungen für den Test über das Elternkonto holen
const sol = await parent.rpc("parent_session_tasks", { p_session: sid });
check(!sol.error && (sol.data as unknown[]).length === 4, "Eltern sehen Musterlösungen");
const solutions = (sol.data as { idx: number; solution: string }[]);

const noPhoto = await api(kid, "grade", { session_id: sid, round: 1, answers: solutions.map((s) => ({ idx: s.idx, answer: "1" })) });
check(noPhoto.status === 400, "Mathe ohne Rechenweg-Foto wird nicht korrigiert");
check((await upload(kid, sid, weg, "solution", 1)).status === 200, "Rechenweg-Foto Runde 1");

// Antworten: Lösungstext (Kurzform vor erstem Komma/Leerzeichen-Satz) für 1–3, absichtlich falsch für 4
const answers = solutions.map((s) => ({
  idx: s.idx,
  answer: s.idx === 4 ? "99/100" : s.solution.split(/[;,.(]| – | - /)[0].replace(/^.*=\s*/, "").trim() || s.solution,
}));
const g1 = await api(kid, "grade", { session_id: sid, round: 1, answers, hints_used: 1 });
check(g1.status === 200, "Runde 1 korrigiert");
const r1 = g1.data.results as { idx: number; correct_1: boolean; comment_1: string; solution?: string }[];
check(r1.find((r) => r.idx === 4)?.correct_1 === false, "Falsche Antwort als falsch erkannt");
check(r1.every((r) => r.solution === undefined), "Runde 1: keine Musterlösung im Response");
console.log(`  (richtig im 1. Versuch: ${r1.filter((r) => r.correct_1).length}/4)`);

if (g1.data.next === "round2") {
  check((await upload(kid, sid, weg, "solution", 2)).status === 200, "Rechenweg-Foto Runde 2");
  const wrong = r1.filter((r) => !r.correct_1);
  const g2 = await api(kid, "grade", { session_id: sid, round: 2, answers: wrong.map((r) => ({ idx: r.idx, answer: "weiß nicht genau, 1/2" })) });
  check(g2.status === 200 && g2.data.next === "summary", "Runde 2 korrigiert");
  const r2 = g2.data.results as { idx: number; correct_1: boolean; solution?: string; comment_2?: string }[];
  check(r2.filter((r) => !r.correct_1).every((r) => typeof r.solution === "string" && r.comment_2), "Nach Runde 2: Lösung + Weg");
}

const bad = await api(kid, "complete", { session_id: sid, summary: "weiß nicht" });
check(bad.status === 200 && bad.data.ok === false, "Zu kurze Zusammenfassung abgelehnt");
const lazy = await api(kid, "complete", { session_id: sid, summary: "keine ahnung keine ahnung keine ahnung lol" });
check(lazy.status === 200 && lazy.data.ok === false, "Unsinnige Zusammenfassung abgelehnt (KI)");
const done = await api(kid, "complete", {
  session_id: sid,
  summary: "Man muss die Brüche erst auf den gleichen Nenner bringen, dann addiert man nur die Zähler und kürzt am Ende.",
});
check(done.status === 200 && done.data.ok === true, "Zusammenfassung akzeptiert");
check(done.data.credited_cents === 100 && done.data.balance_cents === 100, "Gutschrift 1,00 € erscheint");
check(done.data.streak === 1 && done.data.done_today === true, "Serie 1, heute geschafft");
const again = await api(kid, "complete", { session_id: sid, summary: "nochmal" });
check(again.data.already_completed === true && again.data.balance_cents === 100, "Doppelter Abschluss bucht nicht doppelt");
console.log(`  Einheit 1 (API-Zeit): ${Math.round((Date.now() - t1) / 1000)} s`);

// ---------------------------------------------------------------- Einheit 2 am selben Tag (Englisch, ohne Pflichtfoto)
const s2 = await api(kid, "session", { action: "start", subject: "Englisch", struggle: "Simple past von unregelmäßigen Verben" });
const sid2 = (s2.data.session as { id: string }).id;
await upload(kid, sid2, stoff, "material");
check((await explain(kid, { session_id: sid2 })).final.done, "Einheit 2: Erklärung");
const tasks2 = (await api(kid, "generate_tasks", { session_id: sid2 })).data.tasks as unknown[];
check(tasks2.length === 4, "Einheit 2: Aufgaben");
const sol2 = (await parent.rpc("parent_session_tasks", { p_session: sid2 })).data as { idx: number; solution: string }[];
const g21 = await api(kid, "grade", { session_id: sid2, round: 1, answers: sol2.map((s) => ({ idx: s.idx, answer: s.solution.split(/[;,(]/)[0] })) });
if (g21.data.next === "round2") {
  const wrong = (g21.data.results as { idx: number; correct_1: boolean }[]).filter((r) => !r.correct_1);
  await api(kid, "grade", { session_id: sid2, round: 2, answers: wrong.map((r) => ({ idx: r.idx, answer: "went" })) });
}
const done2 = await api(kid, "complete", {
  session_id: sid2,
  summary: "Unregelmäßige Verben haben im simple past eine eigene Form, zum Beispiel go wird zu went und see zu saw.",
});
check(done2.data.ok === true, "Einheit 2 abgeschlossen");
check(done2.data.credited_cents === 0 && done2.data.already_booked_today === true, "Zweite Einheit am selben Tag bucht nichts");
check(done2.data.balance_cents === 100, "Kontostand bleibt 1,00 €");
const ledger = await parent.from("ledger").select("kind, cents").eq("kind", "day");
check(ledger.data!.length === 1, "Genau eine Tagesbuchung im Ledger");

// ---------------------------------------------------------------- Fotos: Geschwisterkind und Löschen
const photos = await parent.from("session_photos").select("storage_path").eq("session_id", sid);
const path = photos.data![0].storage_path as string;
const sisDl = await sister.storage.from("photos").download(path);
check(sisDl.error !== null, "Geschwisterkind kann Foto nicht herunterladen");
const sisUrl = await sister.storage.from("photos").createSignedUrl(path, 60);
check(sisUrl.error !== null, "Geschwisterkind bekommt keine signierte URL");
const sisRows = await sister.from("session_photos").select("id");
check(sisRows.data!.length === 0, "Geschwisterkind sieht keine Fotozeilen");
const sisSessions = await sister.from("sessions").select("id");
check(sisSessions.data!.length === 0, "Geschwisterkind sieht keine Einheiten");
const ownDl = await kid.storage.from("photos").download(path);
check(!ownDl.error, "Kind kann eigenes Foto laden");
const parentDl = await parent.storage.from("photos").download(path);
check(!parentDl.error, "Eltern können Foto laden");

await kid.storage.from("photos").remove([path]);
await parent.storage.from("photos").remove([path]);
const stillThere = await parent.storage.from("photos").download(path);
check(!stillThere.error, "Niemand (Kind/Eltern) kann Fotos löschen");
const overwrite = await kid.storage.from("photos").upload(path, new Blob([weg], { type: "image/jpeg" }), { upsert: true });
const after = await parent.storage.from("photos").download(path);
check(overwrite.error !== null && after.data!.size === stoff.length, "Fotos können nicht überschrieben werden");

// ---------------------------------------------------------------- Eltern: Auszahlen
const childId = (await kid.auth.getUser()).data.user!.id;
const pay = await parent.rpc("pay_out", { p_child: childId });
check(pay.data === 100, "Auszahlung bucht 1,00 €");
const bal = await parent.from("balances").select("balance_cents, paid_out_cents").eq("child_id", childId).single();
check(bal.data!.balance_cents === 0 && bal.data!.paid_out_cents === 100, "Kontostand 0, ausgezahlt 1,00 €");
const kidPay = await kid.rpc("pay_out", { p_child: childId });
check(kidPay.error !== null, "Kind kann nicht auszahlen");

console.log(`\nE2E OK: ${passed} Prüfungen in ${Math.round((Date.now() - t0) / 1000)} s`);
