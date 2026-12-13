// Integrationstest gegen eine lokale Supabase-Instanz (supabase start + functions serve), nie gegen Produktion.
// Prüft die Punkte aus dem Sicherheitsreview vom 2026-12-01:
//  - Kinder (und Eltern) können nicht direkt per Storage-API in den Bucket `photos` schreiben.
//  - Upload über die signierte URL aus `upload_url` funktioniert weiter; das Kind kann sein Foto lesen.
//  - Fotos mit EXIF/XMP/IPTC werden beim Bestätigen serverseitig bereinigt; was sich nicht bereinigen lässt,
//    wird abgelehnt und aus dem Speicher entfernt.
//  - backup_dump enthält keine Passwort-Hashes.
//
// Aufruf (nach `eval "$(supabase status -o env)"`):
//   deno run --node-modules-dir=none --allow-net --allow-env scripts/integration-test.ts
import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2.119.2";
import postgres from "npm:postgres@3.4.7";
import { MOCK_TOKEN } from "./mock-beste-schule-token.ts";

const env = (...names: string[]) => {
  for (const n of names) {
    const v = Deno.env.get(n);
    if (v) return v;
  }
  throw new Error(`Umgebungsvariable fehlt: ${names.join(" / ")}`);
};
const API_URL = env("API_URL");
const ANON = env("ANON_KEY", "PUBLISHABLE_KEY");
const SERVICE = env("SERVICE_ROLE_KEY", "SECRET_KEY");
const DB_URL = env("DB_URL");
if (!/127\.0\.0\.1|localhost/.test(API_URL) || !/127\.0\.0\.1|localhost/.test(DB_URL)) {
  throw new Error("Nur gegen eine lokale Instanz ausführen.");
}

let failed = 0;
let passed = 0;
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) passed++;
  else failed++;
  console.log(`${ok ? "OK  " : "FAIL"} ${name}${!ok && detail !== undefined ? ` – ${JSON.stringify(detail)}` : ""}`);
}

async function call(route: string, body: unknown, token?: string): Promise<{ status: number; data: Record<string, unknown> }> {
  const res = await fetch(`${API_URL}/functions/v1/api/${route}`, {
    method: "POST",
    headers: { "content-type": "application/json", apikey: ANON, "x-sigma-api": "2", ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify(body),
  });
  const text = await res.text();
  let data: Record<string, unknown> = {};
  try {
    data = JSON.parse(text);
  } catch {
    data = { raw: text };
  }
  return { status: res.status, data };
}

async function signIn(email: string, password: string): Promise<{ client: SupabaseClient; token: string }> {
  const client = createClient(API_URL, ANON, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data, error } = await client.auth.signInWithPassword({ email, password });
  if (error || !data.session) throw new Error(`Anmeldung fehlgeschlagen: ${email}: ${error?.message}`);
  return { client, token: data.session.access_token };
}

// --- JPEG-Bausteine (Kopf reicht für die Server-Prüfung) ---
const enc = (s: string) => Array.from(new TextEncoder().encode(s));
function segment(marker: number, payload: number[]): number[] {
  const len = payload.length + 2;
  return [0xff, marker, len >> 8, len & 0xff, ...payload];
}
function jpeg(extra: number[][] = []): Blob {
  const parts: number[] = [0xff, 0xd8];
  parts.push(...segment(0xe0, [...enc("JFIF"), 0, 1, 1, 0, 0, 1, 0, 1, 0, 0]));
  for (const e of extra) parts.push(...e);
  parts.push(...segment(0xdb, [0, 0]));
  parts.push(...segment(0xc0, [0x08, 0x00, 0x10, 0x00, 0x10, 0x01, 0x01, 0x11, 0x00])); // 16×16
  parts.push(0xff, 0xda, 0x00, 0x02, 0x00, 0xff, 0xd9);
  return new Blob([new Uint8Array(parts)], { type: "image/jpeg" });
}
const EXIF_GPS = segment(0xe1, [...enc("Exif"), 0, 0, 0x4d, 0x4d, 0, 0x2a, 0, 0, 0, 8, 0, 1, 0x88, 0x25, 0, 4, 0, 0, 0, 1, 0, 0, 0, 26, 0, 0, 0, 0,
  0, 1, 0, 1, 0, 2, 0, 0, 0, 2, 0x4e, 0, 0, 0, 0, 0, 0, 0]); // IFD0 → GPS-IFD mit GPSLatitudeRef „N“
/** Kopf mit Maßen und einem Exif-Segment, dessen Länge über das Dateiende hinausgeht: nicht bereinigbar. */
function brokenExifJpeg(): Blob {
  const parts: number[] = [0xff, 0xd8];
  parts.push(...segment(0xc0, [0x08, 0x00, 0x10, 0x00, 0x10, 0x01, 0x01, 0x11, 0x00]));
  parts.push(0xff, 0xe1, 0x01, 0x00, ...enc("Exif"), 0, 0);
  return new Blob([new Uint8Array(parts)], { type: "image/jpeg" });
}
const XMP = segment(0xe1, [
  ...enc("http://ns.adobe.com/xap/1.0/"), 0,
  ...enc('<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"><rdf:Description xmlns:exif="http://ns.adobe.com/exif/1.0/" exif:GPSLatitude="51,3.0N"/></rdf:RDF></x:xmpmeta>'),
]);

const sql = postgres(DB_URL, { max: 1, onnotice: () => {} });
const admin = createClient(API_URL, SERVICE, { auth: { persistSession: false, autoRefreshToken: false } });
const stamp = Date.now();
const parentMail = `it-parent-${stamp}@example.com`;
const childMail = `it-child-${stamp}@example.com`;
const pw = `Test-${crypto.randomUUID()}`;

try {
  // --- Familie anlegen wie in Produktion: Einmal-Code → bootstrap → Kind anlegen ---
  const code = `IT-${crypto.randomUUID()}`;
  const hash = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(code))))
    .map((x) => x.toString(16).padStart(2, "0")).join("");
  await sql`insert into private.setup_codes (code_sha256) values (${hash})`;
  const boot = await call("family_admin", {
    action: "bootstrap", setup_code: code, family_name: "IT", display_name: "Elternteil", email: parentMail, password: pw,
  });
  check("Ersteinrichtung per Einmal-Code", boot.status === 200, boot);
  const parent = await signIn(parentMail, pw);
  const created = await call("family_admin", { action: "create_child", display_name: "Kind", grade: 6, email: childMail, password: pw }, parent.token);
  check("Kind anlegen", created.status === 200, created);
  const child = await signIn(childMail, pw);
  const childId = String(created.data.id);
  const { data: prof } = await admin.from("profiles").select("family_id").eq("id", childId).single();
  const familyId = String(prof?.family_id);

  // Spitzname: Eltern setzen ihn (RLS), Kind sieht ihn in „today“; Kind selbst kann ihn nicht setzen
  const nickSet = await parent.client.from("profiles").update({ nickname: "Kiki" }).eq("id", childId).select("id");
  check("Spitzname: Eltern können ihn setzen", !nickSet.error && (nickSet.data ?? []).length === 1, nickSet.error?.message);
  const nickChild = await child.client.from("profiles").update({ nickname: "Boss" }).eq("id", childId).select("id");
  check("Spitzname: Kind kann ihn nicht selbst setzen", (nickChild.data ?? []).length === 0, nickChild);
  const t0 = await call("today", {}, child.token);
  const p0 = t0.data.progress as { week?: unknown[]; level?: { name?: string }; stickers?: { earned: boolean }[]; goals?: { kind?: string; of?: number; stars?: number }[] } | null;
  check("Heute: Spitzname und Spielelemente (Woche, Stufe, Sticker, Wochenziel)",
    t0.status === 200 && t0.data.nickname === "Kiki" && (p0?.week ?? []).length >= 5 && p0?.level?.name === "Samenkorn" &&
      (p0?.stickers ?? []).length > 10 && (p0?.stickers ?? []).every((x) => !x.earned) && p0?.goals?.[0]?.kind === "week" && p0?.goals?.[0]?.of === 5 && p0.goals.length === 1 &&
      !JSON.stringify(t0.data).includes("⭐") &&
      !("balance_cents" in t0.data), t0.data);
  check("Heute ohne Einheit: „noch keine Einheit“ (Schultag) oder „schulfrei“, keine offene Einheit, Aura-Form höchstens 0",
    ["none", "free"].includes(t0.data.today_state as string) && t0.data.open_session_id === null && !t0.data.aura_form, { state: t0.data.today_state, form: t0.data.aura_form });

  const started = await call("session", { action: "start", subject: "Mathe", struggle: "Brüche kürzen" }, child.token);
  check("Einheit starten", started.status === 200, started);
  const session = started.data.session as { id: string; date: string };
  const tStarted = await call("today", {}, child.token);
  check("Heute nach Start: „Einheit angefangen“ mit Link-Ziel zur offenen Einheit",
    tStarted.data.today_state === "started" && tStarted.data.open_session_id === session.id && tStarted.data.done_today === false, tStarted.data);
  const pStarted = await call("today", {}, parent.token);
  const pStartedKid = ((pStarted.data.children ?? []) as Record<string, unknown>[]).find((k) => k.id === childId);
  check("Eltern: dieselbe Logik („heute angefangen, noch nicht fertig“)", pStartedKid?.today_state === "started" && pStartedKid?.open_session_id === session.id, pStartedKid);
  const [yyyy, mm] = session.date.split("-");
  const folder = `${familyId}/${childId}/${yyyy}/${mm}/${session.id}`;

  // --- 1. Direkter Upload per Storage-API ist verboten ---
  const direct = await child.client.storage.from("photos").upload(`${folder}/material-1.jpg`, jpeg(), { contentType: "image/jpeg" });
  check("Kind: direkter Upload in eigenen Ordner wird abgelehnt", !!direct.error, direct.data);
  const directOther = await child.client.storage.from("photos").upload(`${folder}/material-99.jpg`, jpeg(), { contentType: "image/jpeg", upsert: true });
  check("Kind: direkter Upload mit upsert wird abgelehnt", !!directOther.error, directOther.data);
  const parentDirect = await parent.client.storage.from("photos").upload(`${folder}/material-2.jpg`, jpeg(), { contentType: "image/jpeg" });
  check("Elternteil: direkter Upload wird abgelehnt", !!parentDirect.error, parentDirect.data);
  const { data: listed } = await admin.storage.from("photos").list(folder);
  check("Nach den Versuchen liegt nichts im Ordner", (listed ?? []).length === 0, listed);

  // --- 2. Upload über signierte URL funktioniert ---
  const sign = await call("upload_url", { action: "sign", session_id: session.id, kind: "material" }, child.token);
  check("Signierte Upload-URL ausstellen", sign.status === 200 && typeof sign.data.token === "string", sign);
  const path = String(sign.data.path);
  const up = await child.client.storage.from("photos").uploadToSignedUrl(path, String(sign.data.token), jpeg(), { contentType: "image/jpeg" });
  check("Upload über signierte URL", !up.error, up.error?.message);
  const conf = await call("upload_url", { action: "confirm", session_id: session.id, kind: "material", path }, child.token);
  check("Foto bestätigen", conf.status === 200 && typeof conf.data.photo_id === "string", conf);
  const read = await child.client.storage.from("photos").createSignedUrl(path, 60);
  check("Kind kann eigenes Foto lesen (signierte URL)", !read.error && !!read.data?.signedUrl, read.error?.message);
  const overwrite = await child.client.storage.from("photos").uploadToSignedUrl(path, String(sign.data.token), jpeg(), { contentType: "image/jpeg" });
  check("Signierte URL kann ein Foto nicht überschreiben", !!overwrite.error);

  // --- 3. Foto mit Exif (GPS) und XMP wird serverseitig bereinigt und angenommen (wie von iPhone-Browsern) ---
  const sign2 = await call("upload_url", { action: "sign", session_id: session.id, kind: "material" }, child.token);
  const path2 = String(sign2.data.path);
  const up2 = await child.client.storage.from("photos").uploadToSignedUrl(path2, String(sign2.data.token), jpeg([EXIF_GPS, XMP]), { contentType: "image/jpeg" });
  check("Upload mit Exif/XMP kommt an (wird erst beim Bestätigen geprüft)", !up2.error, up2.error?.message);
  const conf2 = await call("upload_url", { action: "confirm", session_id: session.id, kind: "material", path: path2 }, child.token);
  check("Foto mit Exif (GPS) und XMP wird bereinigt angenommen", conf2.status === 200 && typeof conf2.data.photo_id === "string", conf2);
  const { data: stored } = await admin.storage.from("photos").download(path2);
  const storedBytes = new Uint8Array(await stored!.arrayBuffer());
  const storedText = new TextDecoder("latin1").decode(storedBytes);
  check("Gespeicherte Datei ohne Exif/XMP, JFIF bleibt, Bytes passen",
    !storedText.includes("Exif") && !storedText.includes("adobe") && storedText.includes("JFIF") && storedBytes.length === (await jpeg().arrayBuffer()).byteLength &&
      conf2.data.bytes === storedBytes.length, storedBytes.length);

  // --- 3b. Nicht bereinigbares Foto mit Exif wird abgelehnt und entfernt ---
  const sign3 = await call("upload_url", { action: "sign", session_id: session.id, kind: "material" }, child.token);
  const path3 = String(sign3.data.path);
  await child.client.storage.from("photos").uploadToSignedUrl(path3, String(sign3.data.token), brokenExifJpeg(), { contentType: "image/jpeg" });
  const conf3 = await call("upload_url", { action: "confirm", session_id: session.id, kind: "material", path: path3 }, child.token);
  check("Nicht bereinigbares Foto mit Exif wird abgelehnt (422)", conf3.status === 422, conf3);
  const { data: after } = await admin.storage.from("photos").list(folder);
  check("Abgelehntes Foto ist aus dem Speicher entfernt", !(after ?? []).some((o) => path3.endsWith(o.name)), after);
  const { count } = await admin.from("session_photos").select("id", { count: "exact", head: true }).eq("session_id", session.id);
  check("Genau zwei Fotos gespeichert", count === 2, count);

  // --- 4. Backup ohne Passwort-Hashes ---
  const { data: dump, error: dumpErr } = await admin.rpc("backup_dump");
  check("backup_dump läuft", !dumpErr && !!dump, dumpErr?.message);
  const users = (dump?.auth_users ?? []) as Record<string, unknown>[];
  check("backup_dump enthält die Konten", users.some((u) => u.email === childMail) && users.some((u) => u.email === parentMail));
  check("backup_dump enthält keine Passwort-Hashes", users.every((u) => !("encrypted_password" in u)) && !JSON.stringify(dump).includes("$2a$"));
  check("backup_dump für Kind/Eltern nicht aufrufbar", !!(await child.client.rpc("backup_dump")).error && !!(await parent.client.rpc("backup_dump")).error);

  // Backup-Bericht mit Repo-Größe (Anzeige im Elternbereich, Warnung ab 1 GB)
  const backupToken = crypto.randomUUID() + crypto.randomUUID();
  const tokenHash = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(backupToken))))
    .map((b) => b.toString(16).padStart(2, "0")).join("");
  await sql`insert into private.backup_tokens (token_sha256) values (${tokenHash})`;
  const reportRes = await fetch(`${API_URL}/functions/v1/api/backup_export`, {
    method: "POST",
    headers: { "content-type": "application/json", apikey: ANON, "x-backup-token": backupToken },
    body: JSON.stringify({ action: "report", ok: true, restore_ok: true, photo_count: 1, repo_bytes: 1_234_567_890, details: "ok" }),
  });
  await reportRes.body?.cancel();
  const { data: runRows } = await parent.client.from("backup_runs").select("repo_bytes").order("finished_at", { ascending: false }).limit(1);
  check("Backup-Bericht: Repo-Größe gespeichert und für Eltern lesbar", reportRes.status === 200 && runRows?.[0]?.repo_bytes === 1_234_567_890, { status: reportRes.status, runRows });
  const badRes = await fetch(`${API_URL}/functions/v1/api/backup_export`, {
    method: "POST", headers: { "content-type": "application/json", apikey: ANON, "x-backup-token": "x".repeat(40) },
    body: JSON.stringify({ action: "report", ok: true, repo_bytes: 1 }),
  });
  await badRes.body?.cancel();
  check("Backup-Bericht: falsches Token abgelehnt", badRes.status === 401, badRes.status);

  // --- 5. beste.schule (Phase 2) gegen den Ersatzserver mit echten, anonymisierten Antworten ---
  if (Deno.env.get("WITH_BESTE_SCHULE_MOCK")) {
    const bad = await call("school_admin", { action: "preview", token: "FALSCHER-TOKEN-0123456789abc" }, parent.token);
    check("beste.schule: falscher Token → verständlicher Fehler", bad.status === 400 && String(bad.data.error).includes("abgelehnt"), bad);
    const asChild = await call("school_admin", { action: "preview", token: MOCK_TOKEN }, child.token);
    check("beste.schule: Kind darf den Schulzugang nicht verwalten", asChild.status === 403, asChild);
    const prev = await call("school_admin", { action: "preview", token: MOCK_TOKEN }, parent.token);
    const bsStudents = (prev.data.students ?? []) as { id: string }[];
    check("beste.schule: Vorschau zeigt beide Kinder im Konto", prev.status === 200 && bsStudents.length === 2, prev);
    check("beste.schule: Vorschau gibt den Token nicht zurück", !JSON.stringify(prev.data).includes(MOCK_TOKEN));

    const link = await call("school_admin", { action: "link", token: MOCK_TOKEN, mapping: [{ child_id: childId, student_id: bsStudents[0]?.id }] }, parent.token);
    const linkResults = (link.data.results ?? []) as { ok: boolean }[];
    check("beste.schule: verbinden und erster Abgleich", link.status === 200 && linkResults[0]?.ok === true, link);

    const [row] = await sql`select status, vault_secret_id, external_student_id, last_error from public.school_links where child_id = ${childId}`;
    check("beste.schule: Verbindung ok, Token liegt im Vault", row?.status === "ok" && !!row?.vault_secret_id && !JSON.stringify(row).includes(MOCK_TOKEN), row);
    const [vaultRow] = await sql`select decrypted_secret from vault.decrypted_secrets where id = ${row?.vault_secret_id}`;
    check("beste.schule: Vault entschlüsselt den Token", vaultRow?.decrypted_secret === MOCK_TOKEN);
    const [raw] = await sql`select secret from vault.secrets where id = ${row?.vault_secret_id}`;
    check("beste.schule: Token im Vault verschlüsselt (nicht im Klartext)", !!raw && !String(raw.secret).includes(MOCK_TOKEN));

    const [{ n: lessonCount }] = await sql`select count(*)::int as n from public.lessons where child_id = ${childId} and source = 'beste_schule'`;
    const [{ n: examCount }] = await sql`select count(*)::int as n from public.school_events where child_id = ${childId} and kind = 'exam'`;
    const [{ n: freeCount }] = await sql`select count(*)::int as n from public.school_free_days where child_id = ${childId}`;
    check("beste.schule: Stunden gespeichert (47 aus dem Fixture, eine Stunde ohne Fach übersprungen)", lessonCount === 47, lessonCount);
    check("beste.schule: Klassenarbeiten/Tests gespeichert (3)", examCount === 3, examCount);
    check("beste.schule: schulfreie Tage gespeichert", freeCount >= 60, freeCount);

    const { count: childSees } = await child.client.from("school_events").select("id", { count: "exact", head: true });
    check("beste.schule: Kind liest eigene Termine (RLS)", (childSees ?? 0) >= 3, childSees);
    const { data: childLinks } = await child.client.from("school_links").select("id");
    check("beste.schule: Kind sieht keine Zugangsdaten", (childLinks ?? []).length === 0, childLinks);

    const today = await call("today", {}, child.token);
    const school = today.data.school as { connected?: boolean; lessons?: unknown[]; exams?: unknown[] } | undefined;
    check("beste.schule: Heute-Screen meldet Verbindung", today.status === 200 && school?.connected === true, today.data.school);
    const [{ n: topicCount }] = await sql`select count(*)::int as n from public.lessons where child_id = ${childId} and source = 'beste_schule' and note is not null`;
    check("beste.schule: Stundenberichte als Thema der Stunde gespeichert (39 von 47)", topicCount >= 39 && topicCount <= 40, topicCount);

    // erneuter Abgleich (idempotent) und Cron-Zugang
    const again = await call("sync_school", {}, parent.token);
    const [{ n: lessonCount2 }] = await sql`select count(*)::int as n from public.lessons where child_id = ${childId} and source = 'beste_schule'`;
    check("beste.schule: zweiter Abgleich legt nichts doppelt an", again.status === 200 && lessonCount2 === lessonCount, { again, lessonCount2 });
    const cronBad = await fetch(`${API_URL}/functions/v1/api/sync_school`, {
      method: "POST", headers: { "content-type": "application/json", apikey: ANON, "x-cron-token": "falsch" }, body: "{}",
    });
    await cronBad.body?.cancel();
    check("beste.schule: Cron mit falschem Token abgelehnt", cronBad.status === 403, cronBad.status);
    const [cronTok] = await sql`select decrypted_secret from vault.decrypted_secrets where name = 'school_sync_cron_token'`;
    const cronOk = await fetch(`${API_URL}/functions/v1/api/sync_school`, {
      method: "POST", headers: { "content-type": "application/json", apikey: ANON, "x-cron-token": cronTok.decrypted_secret }, body: "{}",
    });
    const cronBody = await cronOk.json();
    check("beste.schule: Cron-Abgleich läuft", cronOk.status === 200 && cronBody.ok === 1, cronBody);

    // Prüfungsmodus: eigener Termin ok, fremder/erfundener Termin abgelehnt
    const [exam] = await sql`select id, subject from public.school_events where child_id = ${childId} and kind = 'exam' limit 1`;
    const prep = await call("session", { action: "start", subject: exam.subject, struggle: "Ich will üben", mode: "exam_prep", topics: "Thema", exam_event_id: exam.id }, child.token);
    check("beste.schule: „Dafür üben“ startet Prüfungsmodus mit Termin", prep.status === 200, prep);
    const [prepRow] = await sql`select mode, exam_event_id from public.sessions where id = ${String((prep.data.session as { id: string })?.id)}`;
    check("beste.schule: Einheit ist mit der Klassenarbeit verknüpft", prepRow?.mode === "exam_prep" && prepRow?.exam_event_id === exam.id, prepRow);
    const prepBad = await call("session", { action: "start", subject: "Mathe", struggle: "Ich will üben", mode: "exam_prep", exam_event_id: crypto.randomUUID() }, child.token);
    check("beste.schule: fremder Termin wird abgelehnt", prepBad.status === 404, prepBad);

    const { data: dump2 } = await admin.rpc("backup_dump");
    check("beste.schule: Backup enthält schulfreie Tage, aber keinen Token",
      Array.isArray(dump2?.school_free_days) && dump2.school_free_days.length >= 60 && !JSON.stringify(dump2).includes(MOCK_TOKEN));
  }

  // Rechte und Optionen pro Kind (SPEC-belohnungen 1, 2); Einheiten laufen gegen den KI-Ersatzserver
  {
    const parentId = String((await parent.client.auth.getUser()).data.user?.id);
    const [me] = await sql`select is_owner from public.profiles where id = ${parentId}`;
    const { data: dumpR } = await admin.rpc("backup_dump");
    check("Sicherung enthält Zuordnung und Optionen pro Kind", (dumpR?.child_settings ?? []).some((r: { child_id: string }) => r.child_id === childId) && (dumpR?.child_managers ?? []).length > 0);
    check("Rechte: erstes Elternkonto ist Hauptkonto", me?.is_owner === true, me);
    const [opt0] = await sql`select money_enabled, stars_enabled from public.child_settings where child_id = ${childId}`;
    check("Optionen: neues Kind hat Geld und Sterne aus", opt0?.money_enabled === false && opt0?.stars_enabled === false, opt0);

    // zweites Elternkonto: verwaltet zunächst niemanden, sieht aber alles
    const p2Mail = `it-parent2-${stamp}@example.com`;
    const p2 = await call("family_admin", { action: "create_parent", display_name: "Elternteil B", email: p2Mail, password: pw }, parent.token);
    check("Rechte: weiteres Elternkonto anlegen", p2.status === 200, p2);
    const parent2 = await signIn(p2Mail, pw);
    const p2Id = String(p2.data.id);
    const seen = await call("today", {}, parent2.token);
    const seenKids = (seen.data.children ?? []) as { id: string; manages: boolean }[];
    check("Rechte: neues Elternkonto sieht das Kind, verwaltet es aber nicht", seen.status === 200 && seenKids.some((k) => k.id === childId && k.manages === false), seen.data);
    const p2Opt = await parent2.client.from("child_settings").update({ stars_enabled: true }).eq("child_id", childId).select("child_id");
    check("Rechte: ohne Verwaltung keine Optionen ändern (API)", (p2Opt.data ?? []).length === 0, p2Opt);
    const p2Pw = await call("family_admin", { action: "set_password", child_id: childId, password: pw + "x" }, parent2.token);
    check("Rechte: ohne Verwaltung kein Kinderpasswort setzen", p2Pw.status === 403, p2Pw);
    const p2Pay = await parent2.client.rpc("pay_out", { p_child: childId });
    check("Rechte: ohne Verwaltung kein Auszahlen", !!p2Pay.error, p2Pay.data);
    const p2Grade = await parent2.client.from("profiles").update({ grade: 9 }).eq("id", childId).select("id");
    check("Rechte: ohne Verwaltung keine Klasse ändern", (p2Grade.data ?? []).length === 0, p2Grade);
    const p2Assign = await call("family_admin", { action: "set_manager", child_id: childId, parent_id: p2Id, manages: true }, parent2.token);
    check("Rechte: nur das Hauptkonto ordnet zu", p2Assign.status === 403, p2Assign);
    const assign = await call("family_admin", { action: "set_manager", child_id: childId, parent_id: p2Id, manages: true }, parent.token);
    const p2Opt2 = await parent2.client.from("child_settings").update({ stars_enabled: false }).eq("child_id", childId).select("child_id");
    check("Rechte: nach Zuordnung durch das Hauptkonto darf es verwalten", assign.status === 200 && (p2Opt2.data ?? []).length === 1, { assign, p2Opt2 });
    const unassign = await call("family_admin", { action: "set_manager", child_id: childId, parent_id: p2Id, manages: false }, parent.token);
    const [link] = await sql`select active from public.child_managers where child_id = ${childId} and parent_id = ${p2Id}`;
    check("Rechte: Zuordnung entziehen setzt active=false (nichts gelöscht)", unassign.status === 200 && link?.active === false, link);
    const selfOff = await call("family_admin", { action: "set_manager", child_id: childId, parent_id: parentId, manages: false }, parent.token);
    check("Rechte: Hauptkonto kann sich nicht selbst entziehen", selfOff.status === 400, selfOff);
    const famP2 = await parent2.client.from("family_settings").update({ exam_lead_days: 2 }).eq("family_id", familyId).select("family_id");
    check("Rechte: Familienwerte nur das Hauptkonto", (famP2.data ?? []).length === 0, famP2);

    if (Deno.env.get("WITH_ANTHROPIC_MOCK")) {
      const unit = async (subject: string, mode = "daily", tok = child.token, summaries = ["weiß nicht, keine Ahnung, ehrlich", "Ich habe gelernt, wie man beim Plusrechnen weiterzählt."]) => {
        const st = await call("session", { action: "start", subject, struggle: "Ich verstehe Plusrechnen nicht ganz", mode, topics: mode === "exam_prep" ? "Plusrechnen" : undefined }, tok);
        const id = (st.data.session as { id: string })?.id;
        const ex = await call("explain", { session_id: id }, tok);
        const gen = await call("generate_tasks", { session_id: id }, tok);
        const tasks = (gen.data.tasks ?? []) as { idx: number }[];
        const gr = await call("grade", { session_id: id, round: 1, answers: tasks.map((t) => ({ idx: t.idx, answer: "5" })) }, tok);
        const tries = [];
        for (const summary of summaries) tries.push(await call("complete", { session_id: id, summary }, tok));
        const bad = tries[0];
        const done = tries[tries.length - 1];
        return { id, ok: st.status === 200 && ex.status === 200 && tasks.length === (mode === "exam_prep" ? 6 : 4) && gr.status === 200, bad, done, tries, debug: { st, ex: ex.data, gen, gr } };
      };
      const ledgerCount = async () => Number((await sql`select count(*)::int as n from public.ledger where child_id = ${childId}`)[0].n);

      // Kein Geld mehr (5.12.2026): keine Beträge, keine Buchungen im ledger; Aura Farming zunächst aus
      const EXAMPLE = "Ich habe verstanden, dass man bei Addition und Multiplikation die Summanden und Faktoren verschieben kann";
      const u1 = await unit("Englisch", "daily", child.token, ["weiß nicht, keine Ahnung, ehrlich", EXAMPLE]);
      check("KI-Ersatz: Einheit läuft durch (Start, Erklärung, Aufgaben, Bewertung)", u1.ok, u1.debug);
      check("Abschluss: „weiß nicht“ wird nicht angenommen", u1.bad.status === 200 && u1.bad.data.ok === false, u1.bad);
      check("Abschluss: Beispielsatz (Vertauschen bei Plus und Mal) gilt im ersten Versuch", u1.done.data.ok === true, u1.done.data);
      const [{ n: attempts1 }] = await sql`select reflection_attempts as n from public.sessions where id = ${u1.id}`;
      check("Abschluss: „weiß nicht“ zählt nicht als Versuch (nur 1 geprüfter Versuch)", attempts1 === 1, attempts1);
      const off = u1.done.data;
      check("Abschluss: Einheit abgeschlossen, Serie läuft", u1.done.status === 200 && off.ok === true && off.streak === 1 && off.done_today === true, off);
      check("Abschluss: keine Beträge in der Antwort", !JSON.stringify(off).includes("cents") && !("money_enabled" in off), off);
      check("Abschluss: nichts im ledger gebucht", (await ledgerCount()) === 0);
      const offProg = off.progress as { goals?: { kind?: string; filled?: number; stars?: number }[]; level?: { units?: number }; stickers?: { id: string; earned: boolean }[] } | null;
      check("Aura aus: Wochenziel ohne Betrag, Stufe und Sticker zählen", offProg?.goals?.length === 1 && offProg.goals[0].kind === "week" && offProg.goals[0].filled === 1 && !offProg.goals[0].stars &&
        offProg.level?.units === 1 && !!offProg.stickers?.find((s) => s.id === "start")?.earned, offProg);
      const tOff = await call("today", {}, child.token);
      check("Aura aus: Startseite ohne Aura, Aura-Form und Beträge, Serie 1", !("aura_form" in tOff.data) && !("stars" in tOff.data) && tOff.data.streak === 1 && !JSON.stringify(tOff.data).includes("cents"), tOff.data);
      const pOff = await call("today", {}, parent.token);
      const pKid = ((pOff.data.children ?? []) as Record<string, unknown>[]).find((k) => k.id === childId);
      const pKidStars = pKid?.stars as { balance: number; reserved: number; week: number } | undefined;
      check("Eltern: Aura-Stand, Wochen-Aura und Aura-Form auch bei ausgeschaltetem Aura Farming (ehrlich 0)",
        !!pKid && pKidStars?.balance === 0 && pKidStars.reserved === 0 && pKidStars.week === 0 && typeof pKid.aura_form === "number" &&
        (pKid.options as { stars_enabled: boolean }).stars_enabled === false && !JSON.stringify(pKid).includes("cents"), pKid);
      // Zu kurz → nochmal (ohne KI); erster geprüfter Versuch „nein“ (MOCKNEIN) → zweiter wird akzeptiert, kein drittes Nachbessern
      const u2 = await unit("Englisch", "daily", child.token, ["Plus halt", "MOCKNEIN ich habe was über Plus gelernt", "MOCKNEIN Plus heißt weiterzählen, glaube ich"]);
      check("Zusammenfassung: 2 Wörter zu kurz, 3 Wörter genügen der Vorprüfung", u2.tries[0].data.ok === false && u2.tries[1].data.ok === false && u2.tries[1].data.kommentar !== u2.tries[0].data.kommentar, u2.tries.map((t) => t.data));
      check("Zusammenfassung: zweiter geprüfter Versuch wird immer akzeptiert (warmer Satz)", u2.done.data.ok === true && String(u2.done.data.kommentar).includes("eigenen Worten"), u2.done.data);

      const onRes = u2.done.data;
      check("Zweite Einheit am Tag: kein neuer Lerntag, nichts im ledger", u2.done.status === 200 && onRes.already_booked_today === true && (await ledgerCount()) === 0, onRes);
      const again = await call("complete", { session_id: u2.id, summary: "Ich habe gelernt, wie man beim Plusrechnen weiterzählt." }, child.token);
      check("Erneuter Abschluss: schon abgeschlossen, nichts gebucht", again.data.already_completed === true && (await ledgerCount()) === 0, again.data);
      // Sterne (SPEC-belohnungen 3): aus → nichts; an → Einheit, Prüfungsbonus, Wochenziel je einmal
      const starRows = async () => (await sql`select kind, stars from public.star_ledger where child_id = ${childId} order by created_at`) as unknown as { kind: string; stars: number }[];
      check("Sterne aus: bisher keine Sternbuchung und kein Sterne-Feld", (await starRows()).length === 0 && !("stars" in onRes), onRes);
      await sql`update public.family_settings set week_goal_days = 1 where family_id = ${familyId}`;
      const starsOn = await parent.client.from("child_settings").update({ stars_enabled: true }).eq("child_id", childId).select("child_id");
      check("Sterne: verwaltendes Elternteil schaltet an", (starsOn.data ?? []).length === 1, starsOn);
      const u3 = await unit("Englisch");
      const s3 = u3.done.data.stars as { balance: number; reserved: number; credited: Record<string, number> } | undefined;
      check("Sterne an: Einheit bringt 10 ⭐ und das Wochenziel 20 ⭐", s3?.credited?.unit === 10 && s3?.credited?.week_goal === 20 && s3?.balance === 30, u3.done.data);
      const g3 = (u3.done.data.progress as { goals?: { kind: string; stars?: number }[] })?.goals ?? [];
      check("Sterne an: genau ein Ziel – das Wochenziel mit Aura, kein Bonusweg", g3.length === 1 && g3[0].kind === "week" && g3[0].stars === 20, g3);
      const u4 = await unit("Englisch", "exam_prep");
      const s4 = u4.done.data.stars as { balance: number; credited: Record<string, number> } | undefined;
      check("Sterne an: Prüfungsvorbereitung bringt nur den Prüfungsbonus (Einheit und Wochenziel schon gebucht)",
        u4.ok && s4?.credited?.exam_bonus === 5 && !s4?.credited?.unit && !s4?.credited?.week_goal && s4?.balance === 35, u4.done.data);
      const u4again = await call("complete", { session_id: u4.id, summary: "Ich habe gelernt, wie man beim Plusrechnen weiterzählt." }, child.token);
      check("Sterne: erneuter Abschluss bucht nichts doppelt", (await starRows()).length === 3 && (u4again.data.stars as { balance: number })?.balance === 35, await starRows());
      const tS = await call("today", {}, child.token);
      check("Sterne an: Startseite zeigt den Stand", (tS.data.stars as { balance: number })?.balance === 35 && tS.data.today_state === "done", tS.data.stars);
      const form = tS.data.aura_form as number | undefined;
      check("Aura-Form: today liefert 0–100, complete ebenso, Aura-Stand bleibt unberührt", typeof form === "number" && form > 0 && form <= 100 &&
        u4again.data.aura_form === form && (tS.data.stars as { balance: number })?.balance === 35, { form, complete: u4again.data.aura_form });
      const pS = await call("today", {}, parent.token);
      const pSKid = ((pS.data.children ?? []) as Record<string, unknown>[]).find((k) => k.id === childId);
      check("Aura-Form: Elternübersicht zeigt sie pro Kind, dazu +35 Aura diese Woche", pSKid?.aura_form === form && (pSKid?.stars as { week: number })?.week === 35, pSKid);

      // Wunschliste: anlegen (Eltern), einlösen (Kind), ablehnen (Eltern), Sterne zurück
      const wish = await parent.client.from("wishes").insert({ child_id: childId, title: "Kinoabend", emoji: "🎬", stars: 30, created_by: parentId }).select("id").single();
      check("Wunsch anlegen (verwaltendes Elternteil)", !wish.error, wish.error);
      const wishP2 = await parent2.client.from("wishes").insert({ child_id: childId, title: "Fremd", stars: 1, created_by: p2Id }).select("id");
      check("Wunsch anlegen ohne Verwaltung abgelehnt (API)", !!wishP2.error, wishP2.data);
      const red = await child.client.rpc("redeem_wish", { p_wish: wish.data?.id });
      const tR = await call("today", {}, child.token);
      check("Einlösen: 30 ⭐ reserviert, 5 frei", !red.error && (tR.data.stars as { balance: number; reserved: number })?.reserved === 30 &&
        (tR.data.stars as { balance: number })?.balance === 5, { err: red.error, stars: tR.data.stars });
      const decP2 = await parent2.client.rpc("decide_redemption", { p_redemption: red.data, p_approve: true, p_note: null });
      check("Entscheiden ohne Verwaltung abgelehnt (API)", !!decP2.error, decP2.data);
      const dec = await parent.client.rpc("decide_redemption", { p_redemption: red.data, p_approve: false, p_note: "Am Wochenende" });
      const tD = await call("today", {}, child.token);
      check("Ablehnen: Sterne sind zurück, nichts reserviert", dec.data === "declined" && (tD.data.stars as { balance: number; reserved: number })?.balance === 35 &&
        (tD.data.stars as { reserved: number })?.reserved === 0, { dec, stars: tD.data.stars });

      // Blitzrunde (SPEC-belohnungen 5): genug alte Aufgaben → Angebot; Server zählt; Sterne einmal pro Tag
      const tB = await call("today", {}, child.token);
      const bInfo = tB.data.blitz as { available: boolean; done_today: boolean; best: number | null } | null;
      check("Blitz: Angebot auf der Startseite (genug Material, heute noch nicht gespielt)", bInfo?.available === true && bInfo.done_today === false && bInfo.best === null, bInfo);
      const b1 = await call("blitz_start", {}, child.token);
      const qs = (b1.data.questions ?? []) as { question: string; options: string[]; correct: number }[];
      check("Blitz: 5 Fragen mit 4 Antworten, richtige Option mitgeliefert", b1.status === 200 && qs.length === 5 &&
        qs.every((q) => q.options.length === 4 && q.correct >= 0 && q.correct < 4), b1);
      const [mat] = await sql`select count(*)::int as n from public.session_tasks t join public.sessions s on s.id = t.session_id
        where t.id = any(${(await sql`select task_ids from public.blitz_runs where id = ${String(b1.data.run_id)}`)[0].task_ids}::uuid[])
          and s.child_id = ${childId} and s.status = 'completed'`;
      check("Blitz: nur eigene Aufgaben aus abgeschlossenen Einheiten", mat.n === 5, mat);
      const f1 = await call("blitz_finish", { run_id: b1.data.run_id, answers: qs.map((q, i) => (i < 4 ? q.correct : (q.correct + 1) % 4)) }, child.token);
      const st1 = f1.data.stars as { balance: number; credited: { blitz: number } } | undefined;
      check("Blitz: Server zählt 4 von 5, erster Rekord, 8 ⭐ (4 × 2)", f1.data.correct === 4 && f1.data.total === 5 && f1.data.new_record === true &&
        f1.data.best_before === null && st1?.credited?.blitz === 8, f1.data);
      const f1again = await call("blitz_finish", { run_id: b1.data.run_id, answers: qs.map((q) => q.correct) }, child.token);
      check("Blitz: Ergebnis lässt sich nicht nachträglich verbessern", f1again.data.correct === 4 && (f1again.data.stars as { credited: { blitz: number } })?.credited?.blitz === 0, f1again.data);
      const b2 = await call("blitz_start", {}, child.token);
      const qs2 = (b2.data.questions ?? []) as { correct: number }[];
      const f2 = await call("blitz_finish", { run_id: b2.data.run_id, answers: qs2.map((q) => q.correct) }, child.token);
      check("Blitz: zweite Runde am Tag – neuer Rekord 5 von 5, aber keine Sterne mehr", f2.data.correct === 5 && f2.data.new_record === true &&
        f2.data.best_before === 4 && (f2.data.stars as { credited: { blitz: number } })?.credited?.blitz === 0, f2.data);
      const otherChild = await call("blitz_finish", { run_id: b2.data.run_id, answers: [] }, parent.token);
      check("Blitz: Elternkonto kann keine Runde abschließen", otherChild.status === 403, otherChild);
      const tB2 = await call("today", {}, child.token);
      check("Blitz: heute gespielt, Rekord 5", (tB2.data.blitz as { done_today: boolean; best: number })?.done_today === true && (tB2.data.blitz as { best: number }).best === 5, tB2.data.blitz);
      // Sterne wieder aus: nichts mehr sichtbar, auch nicht direkt über die Datenbank
      await parent.client.from("child_settings").update({ stars_enabled: false }).eq("child_id", childId);
      const tOffS = await call("today", {}, child.token);
      const direct = await child.client.from("star_ledger").select("id");
      check("Sterne aus: keine Sterne in der Antwort und nicht direkt lesbar", !("stars" in tOffS.data) && !("aura_form" in tOffS.data) && (direct.data ?? []).length === 0 && !JSON.stringify(tOffS.data).includes("⭐"), tOffS.data);
      await sql`update public.family_settings set week_goal_days = 5 where family_id = ${familyId}`;
      // Reaktionen (SPEC-belohnungen 4): auch ein nicht verwaltendes Elternteil darf reagieren
      const react = await parent2.client.from("reactions").insert({ session_id: u1.id, parent_id: p2Id, emoji: "👏", message: "Super gemacht!" }).select("id").single();
      check("Reaktion: Elternteil ohne Verwaltung reagiert auf abgeschlossene Einheit", !react.error, react.error);
      const tRe = await call("today", {}, child.token);
      const fresh = (tRe.data.reactions_new ?? []) as { id: string; emoji: string; message: string; subject: string; parent_name: string }[];
      check("Reaktion: Startseite des Kindes zeigt sie mit Name und Fach", fresh.length === 1 && fresh[0].parent_name === "Elternteil B" &&
        fresh[0].subject === "Englisch" && fresh[0].emoji === "👏" && fresh[0].message === "Super gemacht!", fresh);
      const seen = await child.client.rpc("mark_reactions_seen", { p_ids: fresh.map((r) => r.id) });
      const tRe2 = await call("today", {}, child.token);
      check("Reaktion: nach dem Ansehen nicht mehr neu", seen.data === 1 && ((tRe2.data.reactions_new ?? []) as unknown[]).length === 0, { seen, n: tRe2.data.reactions_new });
      const heft = await child.client.rpc("my_reactions", { p_session: u1.id });
      check("Reaktion: im Heft dauerhaft sichtbar", (heft.data ?? []).length === 1 && heft.data[0].parent_name === "Elternteil B", heft);
      await parent2.client.from("reactions").update({ emoji: "🎉" }).eq("id", react.data?.id);
      const tRe3 = await call("today", {}, child.token);
      check("Reaktion: geänderte Reaktion ist wieder neu", ((tRe3.data.reactions_new ?? []) as { emoji: string }[])[0]?.emoji === "🎉", tRe3.data.reactions_new);
      const [aiLeak] = await sql`select count(*)::int as n from public.session_messages where content like ${"%Super gemacht%"}`;
      check("Reaktion: Text landet nicht im KI-Verlauf", aiLeak.n === 0);
      // Gestaltung (SPEC-belohnungen 7): Freischaltung nach Stufe, nur über die Edge Function
      const lockedLook = await call("set_look", { theme: "neon" }, child.token);
      const [lvl] = await sql`select count(*)::int as n from public.sessions where child_id = ${childId} and status = 'completed'`;
      check("Look: gesperrtes Farbschema abgelehnt (Stufe zu niedrig)", lvl.n < 13 && lockedLook.status === 403, { lockedLook, units: lvl.n });
      const okLook = await call("set_look", { theme: "wald", avatar: "🦊" }, child.token);
      const [prof] = await sql`select theme, avatar from public.profiles where id = ${childId}`;
      check("Look: freigeschaltetes Farbschema und Emoji gespeichert", okLook.status === 200 && prof.theme === "wald" && prof.avatar === "🦊", { okLook, prof });
      const badAvatar = await call("set_look", { avatar: "💩" }, child.token);
      const parentLook = await call("set_look", { theme: "karo" }, parent.token);
      check("Look: freies Emoji und Elternkonto abgelehnt", badAvatar.status === 400 && parentLook.status === 403, { badAvatar, parentLook });
      const tLook = await call("today", {}, child.token);
      check("Look: Startseite kennt Schema und Emoji", (tLook.data.look as { theme: string; avatar: string })?.theme === "wald" && (tLook.data.look as { avatar: string }).avatar === "🦊", tLook.data.look);

      // Teamziel (SPEC-belohnungen 6): aus → nichts; an → gemeinsamer Zähler, eine Einheit pro Kind und Tag
      check("Teamziel aus: nicht in der Antwort", tLook.data.team === null || tLook.data.team === undefined, tLook.data.team);
      await parent.client.from("family_settings").update({ team_goal_enabled: true, team_goal_units: 2, team_goal_reward: "Pizzaabend" }).eq("family_id", familyId);
      const tTeam = await call("today", {}, child.token);
      check("Teamziel an: 1 von 2 (mehrere Einheiten heute zählen einmal)", JSON.stringify(tTeam.data.team) === JSON.stringify({ units: 1, of: 2, reward: "Pizzaabend", reached: false }), tTeam.data.team);
      const kid2Mail = `it-kind2-${stamp}@example.com`;
      const kid2 = await call("family_admin", { action: "create_child", display_name: "Geschwisterkind", grade: 4, email: kid2Mail, password: pw }, parent.token);
      const child2 = await signIn(kid2Mail, pw);
      const u5 = await unit("Deutsch", "daily", child2.token);
      const team5 = u5.done.data.team as { units: number; of: number; reached: boolean; reached_now: boolean } | undefined;
      check("Teamziel: zweites Kind macht den letzten Schritt → erreicht, nur bei ihm „gerade erreicht“", kid2.status === 200 && team5?.reached === true && team5.reached_now === true && team5.units === 2, u5.done.data.team);
      const tTeam2 = await call("today", {}, child.token);
      check("Teamziel: erstes Kind sieht „erreicht“ ohne Aufschlüsselung", (tTeam2.data.team as { reached: boolean })?.reached === true && !JSON.stringify(tTeam2.data.team).includes(childId), tTeam2.data.team);
      const pTeam = await call("today", {}, parent.token);
      check("Teamziel: Elternansicht „erreicht“", (pTeam.data.team as { reached: boolean })?.reached === true, pTeam.data.team);
      await parent.client.from("family_settings").update({ team_goal_enabled: false }).eq("family_id", familyId);

      // KI-Verbrauch: nur Hauptkonto, nur Summen (Ersatz-KI liefert wenige Tokens, daher Höchstpreise für die Warnung); die Ersatz-Modelle im CI haben keinen Preis → Hinweis statt Zahl
      type Usage = { total_micro: number; budget_micro: number; warn: boolean; calls_today: number; units_completed: number; avg_per_unit_micro: number | null;
        per_child: { id: string; name: string; micro: number; calls: number }[]; unknown_models: { model: string; calls: number }[]; missing_prices: string[] };
      const use1 = await call("ai_usage", {}, parent.token);
      const u1d = use1.data as unknown as Usage;
      check("KI-Verbrauch: Hauptkonto bekommt Summen, Ersatz-Modelle als unbekannt, fehlende Preise gemeldet",
        use1.status === 200 && u1d.total_micro === 0 && u1d.budget_micro === 20_000_000 && u1d.calls_today > 0 &&
          u1d.unknown_models.some((m) => m.model === "mock-main") && u1d.missing_prices.includes("mock-main") && u1d.missing_prices.includes("mock-quick"), use1.data);
      check("KI-Verbrauch: keine Rohdaten (keine Token-Zahlen, keine Einheiten-IDs)",
        !JSON.stringify(use1.data).includes("input_tokens") && !JSON.stringify(use1.data).includes(u1.id), use1.data);
      const { data: fsRow } = await parent.client.from("family_settings").select("ai_price_table").eq("family_id", familyId).single();
      const table = fsRow?.ai_price_table as { checked_on: string; models: Record<string, unknown> };
      const priced = await parent.client.from("family_settings").update({
        monthly_ai_budget_usd: 0.01,
        ai_price_table: { ...table, models: { ...table.models, "mock-main": { input: 1000, output: 1000 }, "mock-quick": { input: 1000, output: 1000 } } },
      }).eq("family_id", familyId).select("family_id");
      check("KI-Verbrauch: Hauptkonto trägt Preise und Budget ein", !priced.error && (priced.data ?? []).length === 1, priced.error?.message);
      const use2 = await call("ai_usage", {}, parent.token);
      const u2d = use2.data as unknown as Usage;
      const kidSum = u2d.per_child.reduce((n, c) => n + c.micro, 0);
      check("KI-Verbrauch: mit Preisen Zahlen > 0, Summe = Kinder, Ø pro Einheit, Warnung bei kleinem Budget",
        use2.status === 200 && u2d.total_micro > 0 && kidSum === u2d.total_micro && u2d.unknown_models.length === 0 && u2d.missing_prices.length === 0 &&
          u2d.units_completed > 0 && (u2d.avg_per_unit_micro ?? 0) > 0 && u2d.warn === true && u2d.per_child.some((c) => c.name === "Geschwisterkind" && c.calls > 0), use2.data);
      const use3 = await call("ai_usage", {}, parent2.token);
      check("KI-Verbrauch: zweites Elternteil (kein Hauptkonto) → 403", use3.status === 403, use3);
      const use4 = await call("ai_usage", {}, child.token);
      check("KI-Verbrauch: Kind → 403", use4.status === 403, use4);
      const p2Budget = await parent2.client.from("family_settings").update({ monthly_ai_budget_usd: 999 }).eq("family_id", familyId).select("family_id");
      check("KI-Verbrauch: zweites Elternteil kann das Budget nicht ändern", (p2Budget.data ?? []).length === 0, p2Budget);

      // Ausführliche Hilfe nur auf Wunsch (DECISIONS 88 ff., 115 ff.): Knopf, Feststecken, zurück zur selben Aufgabe,
      // Abbruch nach drei Erklärungen. Keine Prüfaufgaben mehr.
      await sql`update public.family_settings set daily_ai_call_limit = 500 where family_id = ${familyId}`;
      const prep = async (subject: string) => {
        const st = await call("session", { action: "start", subject, struggle: "Ich verstehe Plusrechnen nicht ganz" }, child.token);
        const id = (st.data.session as { id: string })?.id;
        await call("explain", { session_id: id }, child.token);
        const gen = await call("generate_tasks", { session_id: id }, child.token);
        return { id, tasks: (gen.data.tasks ?? []) as { idx: number }[] };
      };
      const hs = await prep("Biologie");
      const help = (action: string, idx: number, extra: Record<string, unknown> = {}) => call("help", { action, session_id: hs.id, idx, ...extra }, child.token);
      const htask = (action: string, extra: Record<string, unknown> = {}) => call("task", { action, session_id: hs.id, ...extra }, child.token);
      type HT = { idx: number; outcome: string | null; solution?: string; attempts: number };
      const h1 = await help("start", 1);
      const h1d = h1.data.help as { status: string; explanations: string[]; topic: string; max: number };
      check("Hilfe: Knopf „Versteh ich nicht“ startet ausführliche Erklärung mit Thema", h1.status === 200 && h1d.status === "explaining" && h1d.explanations.length === 1 && h1d.topic === "Plusrechnen" && h1d.max === 3, h1.data);
      const h1b = await help("again", 1);
      check("Hilfe: „nochmal ausführlicher“ → zweite Erklärung, die erste bleibt", (h1b.data.help as { explanations: string[] }).explanations.length === 2 &&
        (h1b.data.help as { explanations: string[] }).explanations[1].startsWith("Erklärung 2"), h1b.data);
      const whileHelp = await htask("check", { idx: 1, answer: "5" });
      check("Hilfe: während der Erklärung wird nicht geprüft", whileHelp.status === 409, whileHelp.data);
      const h1c = await help("got_it", 1);
      const hst1 = await htask("state");
      const t1s = (hst1.data.tasks as HT[])[0];
      check("Hilfe: „Jetzt hab ich’s“ → zurück zur SELBEN Aufgabe, keine Prüfaufgabe, keine neue Aufgabe, keine Lösung",
        h1c.data.outcome === "understood" && h1c.data.back === true && String(h1c.data.message).includes("nochmal selbst") && !("check_question" in (h1c.data.help as object)) &&
        hst1.data.current === 1 && (hst1.data.tasks as HT[]).length === 4 && t1s.outcome === null && t1s.solution === undefined, { h1c: h1c.data, hst1: hst1.data });
      const h1ok = await htask("check", { idx: 1, answer: "5" });
      check("Hilfe: danach selbst gelöst → zählt als richtig „mit Erklärung“", h1ok.data.correct === true && (h1ok.data.tasks as HT[])[0].outcome === "help", h1ok.data);
      // Aufgabe 2: Frust-Antwort zählt als Versuch (ohne KI), keine Erklärung von selbst
      const hf2 = await htask("check", { idx: 2, answer: "keine Ahnung … GAR NICHT VERSTANDEN" });
      check("Hilfe: Frust-Antwort → kurz „falsch“, keine Erklärung startet von selbst", hf2.data.correct === false && hf2.data.next === "retry" && hf2.data.comment === "" &&
        Number((await sql`select count(*)::int as n from public.task_help where session_id = ${hs.id} and task_idx = 2`)[0].n) === 0, hf2.data);
      const h2 = await help("start", 2);
      check("Hilfe: Grund „festgesteckt“ wird erkannt", h2.status === 200, h2.data);
      const [why] = await sql`select reason from public.task_help where session_id = ${hs.id} and task_idx = 2`;
      check("Hilfe: Verlauf gespeichert mit Grund „stuck“", why?.reason === "stuck", why);
      await htask("check", { idx: 3, answer: "9" });
      await htask("check", { idx: 4, answer: "11" });
      // E-Mail-Empfänger: nur wer das Kind verwaltet, trägt sie ein; das Kind liest sie nicht
      const recIns = await parent.client.from("notify_recipients").insert({ child_id: childId, emails: ["eltern-a@example.com", "eltern-b@example.com"] }).select("emails");
      const recP2 = await parent2.client.from("notify_recipients").update({ emails: ["fremd@example.com"] }).eq("child_id", childId).select("emails");
      const recKid = await child.client.from("notify_recipients").select("emails");
      check("E-Mail: verwaltendes Elternteil trägt Empfänger ein, anderes nicht, Kind liest nichts",
        !recIns.error && (recIns.data ?? []).length === 1 && (recP2.data ?? []).length === 0 && (recKid.data ?? []).length === 0, { recIns, recP2: recP2.data, recKid: recKid.data });
      // Elternteil B (verwaltet nicht) schaltet E-Mails für sich ein → bekommt sie an die Login-Adresse
      const optB = await parent2.client.from("notify_optin").insert({ parent_id: p2Id, child_id: childId, enabled: true }).select("enabled");
      const optForeign = await parent2.client.from("notify_optin").insert({ parent_id: parentId, child_id: childId, enabled: true }).select("enabled");
      check("E-Mail: jedes Elternkonto schaltet nur für sich selbst ein", (optB.data ?? []).length === 1 && !!optForeign.error, { optB, optForeign: optForeign.error?.message });
      const recBad = await parent.client.from("notify_recipients").update({ emails: ["kaputt"] }).eq("child_id", childId).select("emails");
      check("E-Mail: ungültige Adresse wird abgelehnt", !!recBad.error, recBad);
      await help("again", 2);
      await help("again", 2);
      const h2end = await help("again", 2);
      const st2 = await htask("state");
      const t2s = (st2.data.tasks as HT[])[1];
      check("Hilfe: nach der dritten Erklärung freundlich an die Eltern, Lösungsweg aufgedeckt („Lösung angesehen“)", h2end.data.outcome === "parents" && (h2end.data.help as { status: string }).status === "parents" &&
        String(h2end.data.message).includes("Mama oder Papa") && t2s.outcome === "revealed" && String(t2s.solution).includes("Ergebnis: 7"), { h2end: h2end.data, t2s });
      const sentMails = async () => (await (await fetch("http://127.0.0.1:8789/sent")).json()) as { to: { email: string }[]; subject: string; textContent: string; sender: { email: string } }[];
      const [logP] = await sql`select ok, recipients, kind, error from public.notification_log where session_id = ${hs.id} and kind = 'parents'`;
      const mailP = (await sentMails()).find((m) => m.subject.includes("Biologie: Plusrechnen"));
      check("E-Mail: sofort an eingeschaltete Elternkonten und weitere Adressen, mit Fach, Thema und Link zur Einheit", logP?.ok === true && logP.recipients === 3 &&
        JSON.stringify(mailP?.to) === JSON.stringify([{ email: p2Mail.toLowerCase() }, { email: "eltern-a@example.com" }, { email: "eltern-b@example.com" }]) && !!mailP?.textContent.includes(`#/eltern/einheiten/${hs.id}`) &&
        mailP?.sender.email === "absender@example.com", { logP, mailP });
      const [sess] = await sql`select status, first_correct from public.sessions where id = ${hs.id}`;
      check("Hilfe: danach sind alle Aufgaben erledigt, weiter zur Zusammenfassung", sess.status === "tasks_done" && sess.first_correct === 3, sess);
      const hDone = await call("complete", { session_id: hs.id, summary: "Ich habe gelernt, wie man beim Plusrechnen weiterzählt. TESTSORGE" }, child.token);
      check("Hilfe: Einheit schließt normal ab (Hilfe holen fühlt sich nicht wie Verlieren an)", hDone.status === 200 && hDone.data.ok === true, hDone.data);
      const sorgeLogs = await sql`select ok from public.notification_log where session_id = ${hs.id} and kind = 'sorge'`;
      const mailS = (await sentMails()).filter((m) => m.subject.startsWith("Sigma Brain: Bitte schau bei"));
      check("E-Mail: bei Anzeichen von Belastung sofort, genau einmal, ohne Text des Kindes", sorgeLogs.length === 1 && sorgeLogs[0].ok === true && mailS.length === 1 &&
        !mailS[0].textContent.includes("TESTSORGE") && !mailS[0].textContent.includes("Plusrechnen weiterzählt"), { sorgeLogs, mailS });
      const logKid = await child.client.from("notification_log").select("id");
      check("E-Mail: Kind sieht das Protokoll nicht", (logKid.data ?? []).length === 0, logKid);
      const kidRead = await child.client.from("task_help").select("check_solution");
      const parentRead = await parent.client.from("task_help").select("task_idx, status, topic").eq("session_id", hs.id).order("task_idx");
      check("Hilfe: Kind liest den Verlauf (samt Prüflösung) nicht direkt, Eltern sehen beide Themen",
        (kidRead.data ?? []).length === 0 && JSON.stringify(parentRead.data) === JSON.stringify([{ task_idx: 1, status: "understood", topic: "Plusrechnen" }, { task_idx: 2, status: "parents", topic: "Plusrechnen" }]), { kid: kidRead, parent: parentRead.data });
      const doneAgain = await call("help", { action: "again", session_id: hs.id, idx: 2 }, child.token);
      check("Hilfe: nach Abschluss der Einheit keine Hilfe mehr", doneAgain.status === 409, doneAgain.data);
      // Wiederholt festgesteckt (zweite Einheit mit Hilfe im selben Fach) → nächste Einheit mit 6 Aufgaben
      const hs2 = await prep("Biologie");
      check("Gedächtnis: nach einer Einheit mit Hilfe noch normal 4 Aufgaben", hs2.tasks.length === 4, hs2.tasks.length);
      await call("help", { action: "start", session_id: hs2.id, idx: 1 }, child.token);
      await call("session", { action: "abandon", session_id: hs2.id }, child.token);
      const hs3 = await prep("Biologie");
      check("Gedächtnis: Thema wiederholt festgesteckt (zwei Einheiten) → 6 Übungsaufgaben", hs3.tasks.length === 6, hs3.tasks.length);
      const other = await prep("Englisch");
      check("Gedächtnis: anderes Fach bleibt bei 4 Aufgaben", other.tasks.length === 4, other.tasks.length);
      await call("session", { action: "abandon", session_id: hs3.id }, child.token);
      await call("session", { action: "abandon", session_id: other.id }, child.token);
      // --- Falsche Antworten (DECISIONS 115 ff.): kurze Meldung, Tipp auf Wunsch, gleiche Aufgabe, Lösungsweg erst auf Wunsch ---
      {
        const st = await call("session", { action: "start", subject: "Physik", struggle: "Ich verstehe Plusrechnen nicht ganz" }, child.token);
        const sid = (st.data.session as { id: string }).id;
        const up = async (kind: string, round: number | undefined, taskIdx: number | undefined, blob: Blob) => {
          const s = await call("upload_url", { action: "sign", session_id: sid, kind, round, task_idx: taskIdx }, child.token);
          if (s.status !== 200) return s;
          const u = await child.client.storage.from("photos").uploadToSignedUrl(String(s.data.path), String(s.data.token), blob, { contentType: "image/jpeg" });
          if (u.error) return { status: 500, data: { error: u.error.message } };
          const c = await call("upload_url", { action: "confirm", session_id: sid, kind, round, task_idx: taskIdx, path: s.data.path }, child.token);
          return { ...c, path: String(s.data.path) };
        };
        const mat = await up("material", undefined, undefined, jpeg());
        await call("explain", { session_id: sid }, child.token);
        await call("generate_tasks", { session_id: sid }, child.token);
        type T = { idx: number; outcome: string | null; solution?: string; tips: string[]; can_tip: boolean; attempts: number; revealed: boolean; reveal_reason: string | null; comment: string | null };
        const task = (action: string, extra: Record<string, unknown> = {}) => call("task", { action, session_id: sid, ...extra }, child.token);
        const of = (r: { data: Record<string, unknown> }, idx: number) => (r.data.tasks as T[]).find((t) => t.idx === idx)!;
        const s0 = await task("state");
        const t0 = s0.data.tasks as T[];
        check("Aufgaben: Zwischenstand – 4 Aufgaben, aktuelle ist die erste, keine Lösung", s0.status === 200 && t0.length === 4 && s0.data.current === 1 &&
          t0.every((t) => t.solution === undefined) && !JSON.stringify(s0.data).includes("Ergebnis"), s0.data);
        const c1 = await task("check", { idx: 1, answer: "5" });
        check("Aufgaben: richtig → sofort Rückmeldung, weiter zur nächsten", c1.data.correct === true && c1.data.next === "next" && c1.data.current === 2 && of(c1, 1).outcome === "ok", c1.data);

        // Aufgabe 2: falsch → nur kurze Meldung (kein Kommentar, keine Lösung), gleiche Aufgabe bleibt aktuell
        const c2a = await task("check", { idx: 2, answer: "1" });
        check("Falsch: keine Erklärung, kein Lösungsweg, keine neue Aufgabe – dieselbe Aufgabe bleibt", c2a.data.correct === false && c2a.data.next === "retry" &&
          c2a.data.comment === "" && c2a.data.attempts_left === 2 && c2a.data.current === 2 && of(c2a, 2).solution === undefined && of(c2a, 2).can_tip === true &&
          (c2a.data.tasks as T[]).length === 4 && !JSON.stringify(c2a.data).includes("Ergebnis"), c2a.data);
        const tip1 = await task("tip", { idx: 2 });
        check("Tipp: genau ein kurzer Hinweis ohne Ergebnis, danach dieselbe Aufgabe", tip1.status === 200 && typeof tip1.data.tip === "string" && String(tip1.data.tip).length < 200 &&
          !/\b7\b/.test(String(tip1.data.tip)) && of(tip1, 2).tips.length === 1 && of(tip1, 2).can_tip === false && tip1.data.current === 2 && of(tip1, 2).solution === undefined, tip1.data);
        check("Tipp: bezieht sich auf die tatsächliche Antwort des Kindes (Versuche gehen in den Prompt)", String(tip1.data.tip).includes("„1“"), tip1.data);
        const tipAgain = await task("tip", { idx: 2 });
        check("Tipp: höchstens einer pro falschem Versuch", tipAgain.data.limit === true && of(tipAgain, 2).tips.length === 1, tipAgain.data);
        const s1 = await task("state");
        check("Aufgaben: Fortsetzen nach Neuladen bei derselben Aufgabe mit Tipp", s1.data.current === 2 && of(s1, 2).attempts === 1 && of(s1, 2).tips.length === 1, s1.data);
        // zweiter Versuch falsch; der zweite Tipp würde das Ergebnis verraten (Mock) → Server nimmt einen Ersatz-Tipp
        const c2b = await task("check", { idx: 2, answer: "TIPPLECK" });
        const tip2 = await task("tip", { idx: 2 });
        check("Tipp: verrät die KI das Ergebnis, kommt ein Ersatz-Tipp ohne Ergebnis", c2b.data.next === "retry" && tip2.status === 200 &&
          !String(tip2.data.tip).includes("7") && of(tip2, 2).tips.length === 2 && of(tip2, 2).can_tip === false, { c2b: c2b.data, tip2: tip2.data });
        const [dbTips] = await sql`select jsonb_array_length(tips) as n from public.session_tasks where session_id = ${sid} and idx = 2`;
        check("Grenzen: höchstens 2 Tipps pro Aufgabe", dbTips.n === 2, dbTips);
        // dritter Versuch falsch → Lösungsweg automatisch
        const c2c = await task("check", { idx: 2, answer: "3" });
        check("Grenzen: 3. Versuch falsch → Lösungsweg automatisch (nummeriert, mit Ergebnis), dann weiter",
          c2c.data.next === "revealed" && of(c2c, 2).revealed === true && of(c2c, 2).reveal_reason === "auto" && of(c2c, 2).outcome === "revealed" &&
          String(of(c2c, 2).solution).startsWith("1. ") && String(of(c2c, 2).solution).includes("Ergebnis: 7") && c2c.data.current === 3, c2c.data);
        check("Lösungsweg: dazu ein Satz zum tatsächlichen Fehler (zitiert den letzten Versuch)",
          String((of(c2c, 2) as T & { reveal_note?: string }).reveal_note).includes("„3“"), of(c2c, 2));
        const c2d = await task("check", { idx: 2, answer: "7" });
        check("Grenzen: kein 4. Versuch", c2d.data.repeated === true, c2d.data);

        // Aufgabe 3: „Keine Ahnung – zeig mir den Lösungsweg“ → Lösungsweg, weiter; „Versteh ich trotzdem nicht“ → Erklärung
        const c3 = await task("check", { idx: 3, answer: "1" });
        const kidSol = await child.client.from("session_tasks").select("solution").eq("session_id", sid);
        check("Musterlösung: vor dem Knopf nicht lesbar (weder Antwort noch Tabelle)", of(c3, 3).solution === undefined && !!kidSol.error, { c3: c3.data, kidSol: kidSol.error?.message });
        check("Fehler-Satz: vor dem Aufdecken nicht sichtbar", !(of(c3, 3) as T & { reveal_note?: string }).reveal_note, of(c3, 3));
        const r3 = await task("reveal", { idx: 3 });
        check("„Keine Ahnung“: Lösungsweg erst jetzt, Aufgabe zählt als „Lösung angesehen“, weiter zur nächsten",
          String(of(r3, 3).solution).includes("Ergebnis: 9") && of(r3, 3).outcome === "revealed" && of(r3, 3).reveal_reason === "button" && r3.data.current === 4, r3.data);
        check("„Keine Ahnung“ nach einem Versuch: Fehler-Satz bezieht sich auf genau diese Antwort", String((of(r3, 3) as T & { reveal_note?: string }).reveal_note).includes("„1“"), of(r3, 3));
        const lost = await call("help", { action: "start", session_id: sid, idx: 3 }, child.token);
        const [why3] = await sql`select reason from public.task_help where session_id = ${sid} and task_idx = 3`;
        check("„Versteh ich trotzdem nicht“: führt zur ausführlichen Erklärung", lost.status === 200 && why3?.reason === "after_solution", { lost: lost.data, why3 });
        const s3 = await task("state");
        check("Aufgaben: während der Erklärung ist die Einheit nicht fertig", s3.data.done === false, s3.data);
        const back3 = await call("help", { action: "got_it", session_id: sid, idx: 3 }, child.token);
        check("Hilfe: Aufgabe schon aufgedeckt → „Jetzt hab ich’s“ führt weiter (nicht zurück)", back3.data.back === false, back3.data);

        // Notizblock zu Aufgabe 4 (mit Exif wie aus WebKit) → ohne Metadaten gespeichert, KI sieht den Weg
        const sc = await up("scratch", 1, 4, jpeg([EXIF_GPS]));
        const { data: scBlob } = await admin.storage.from("photos").download(String((sc as { path: string }).path));
        const scText = new TextDecoder("latin1").decode(new Uint8Array(await scBlob!.arrayBuffer()));
        const [scRow] = await sql`select kind, round, task_idx from public.session_photos where storage_path = ${String((sc as { path: string }).path)}`;
        check("Notizblock: Upload ohne Metadaten, gehört zu Aufgabe 4 / Versuch 1", sc.status === 200 && !scText.includes("Exif") && scRow?.kind === "scratch" && scRow.task_idx === 4 && scRow.round === 1, { sc, scRow });
        const sc3 = await call("upload_url", { action: "sign", session_id: sid, kind: "scratch", round: 3, task_idx: 4 }, child.token);
        check("Notizblock: auch zum 3. Versuch möglich", sc3.status === 200, sc3.data);
        // Foto-Grenzen pro Zweck: Stoff-Foto zählt nicht mit, 4 Rechenweg-Fotos zu Aufgabe 4 gehen, das 5. nicht (mit Zahl)
        const sols = [];
        for (let i = 0; i < 4; i++) sols.push(await up("solution", 1, 4, jpeg()));
        const fifth = await call("upload_url", { action: "sign", session_id: sid, kind: "solution", round: 1, task_idx: 4 }, child.token);
        check("Fotos: Grenze pro Zweck – 1 Stoff-Foto + 4 Rechenweg-Fotos gehen, das 5. nicht, Meldung nennt die Zahl",
          mat.status === 200 && sols.every((r) => r.status === 200) && fifth.status === 409 && String(fifth.data.error).includes("schon 4 Fotos") && String(fifth.data.error).includes("Aufgabe 4"),
          { sols: sols.map((r) => r.status), fifth: fifth.data });
        await task("hint", { idx: 4 });
        const c4 = await task("check", { idx: 4, answer: "11" });
        check("Notizblock: KI bezieht den Weg ein, bewertet das Ergebnis; mit „Tipp zeigen“ → „mit Tipp“", c4.data.correct === true && String(c4.data.comment).includes("Notizblock") && of(c4, 4).outcome === "tip", c4.data);
        const asParent = await call("task", { action: "check", session_id: sid, idx: 4, answer: "11" }, parent.token);
        check("Aufgaben: nur das Kind selbst prüft", asParent.status === 403, asParent);
        const [ss] = await sql`select status, first_correct, task_count, hints_used from public.sessions where id = ${sid}`;
        const s4 = await task("state");
        const [extra] = await sql`select count(*)::int as n, count(check_question)::int as cq from public.task_help where session_id = ${sid}`;
        check("Aufgaben: alle erledigt (gelöst oder Lösung angesehen) → Zusammenfassung; keine Folge- oder Prüfaufgaben",
          s4.data.done === true && ss.status === "tasks_done" && ss.first_correct === 2 && ss.task_count === 4 && ss.hints_used === 2 && (s4.data.tasks as T[]).length === 4 && extra.cq === 0,
          { ss, s4: s4.data, extra });
        const pt = await parent.client.rpc("parent_session_tasks", { p_session: sid });
        const p2t = ((pt.data ?? []) as { idx: number; reveal_reason: string | null; tips: unknown[] }[]).find((r) => r.idx === 2);
        check("Eltern: sehen Tipps und warum die Lösung aufgedeckt wurde", p2t?.reveal_reason === "auto" && p2t.tips.length === 2, pt.data);
        const doneSum = await call("complete", { session_id: sid, summary: "Ich habe gelernt, wie man beim Plusrechnen weiterzählt." }, child.token);
        check("Aufgaben: Abschluss wie bisher (Aura fürs Dranbleiben)", doneSum.data.ok === true, doneSum.data);
        const parentPhotos = await parent.client.from("session_photos").select("kind, task_idx").eq("session_id", sid).eq("kind", "scratch");
        check("Notizblock: im Elternbereich lesbar", (parentPhotos.data ?? []).length === 1 && parentPhotos.data?.[0].task_idx === 4, parentPhotos);
      }
      // --- Fairere Bewertung (DECISIONS 122): korrigieren ja, wegen Kleinigkeiten ablehnen nein ---
      {
        const en = await prep("Englisch");
        const sol = "1. Verneinung von „to be“ in der Vergangenheit: was + not.\nErgebnis: She wasn't in the kitchen.";
        await sql`update public.session_tasks set question = 'Verneine: She was in the kitchen.', solution = ${sol} where session_id = ${en.id}`;
        type FT = { idx: number; outcome: string | null };
        const chk = (idx: number, answer: string) => call("task", { action: "check", session_id: en.id, idx, answer }, child.token);
        const outcomeOf = (r: { data: Record<string, unknown> }, idx: number) => (r.data.tasks as FT[]).find((t) => t.idx === idx)?.outcome;
        // Mock-KI sagt hier „falsch“ (nicht wörtlich gleich) – das Sicherheitsnetz erkennt die Langform
        const f1 = await chk(1, "She was not in the kitchen");
        check("Fair: Langform „She was not in the kitchen“ → richtig, mit Hinweis auf die Kurzform, zählt als „richtig“ (nicht „mit Tipp“)",
          f1.data.correct === true && f1.data.next === "next" && String(f1.data.note).includes("wasn't") && outcomeOf(f1, 1) === "ok", f1.data);
        const f2 = await chk(2, "She was’nt in the kitchen");
        const [a2] = await sql`select answer_1, comment_1 from public.session_tasks where session_id = ${en.id} and idx = 2`;
        check("Fair: „She was’nt in the kitchen“ (iPhone-Apostroph, verrutscht) → richtig mit Hinweis; Apostroph vereinheitlicht gespeichert, Hinweis auch für Eltern",
          f2.data.correct === true && String(f2.data.note).length > 0 && a2.answer_1 === "She was'nt in the kitchen" && a2.comment_1 === f2.data.note, { f2: f2.data, a2 });
        const f3 = await chk(3, "she wasn’t in the kitchen");
        check("Fair: nur Kleinschreibung und Punkt fehlt → richtig, ohne Hinweis", f3.data.correct === true && f3.data.note === "" && outcomeOf(f3, 3) === "ok", f3.data);
        const f4 = await chk(4, "She were not in the kitchen");
        check("Fair: „She were not in the kitchen“ → falsch, genau das wird geprüft", f4.data.correct === false && f4.data.next === "retry" && f4.data.note === "", f4.data);
        const f4b = await chk(4, "She wasn't in the kitchen!");
        check("Fair: Hinweis der KI bei richtig (nicht ganz perfekt) kommt an, Aufgabe zählt als gelöst",
          f4b.data.correct === true && String(f4b.data.note).startsWith("Kleiner Tipp") && outcomeOf(f4b, 4) !== null && outcomeOf(f4b, 4) !== "revealed", f4b.data);
        await call("session", { action: "abandon", session_id: en.id }, child.token);
      }
      // --- „Noch ein Schwung?“ (DECISIONS 125): höchstens 3 Extra-Schwünge, Aura erst nach Abschluss eines Schwungs ---
      {
        await parent.client.from("child_settings").update({ stars_enabled: true }).eq("child_id", childId);
        const old6 = await parent.client.rpc("set_aura_rules", { p_per_unit: 10, p_other: null, p_exam_bonus: 5, p_week_goal: 20, p_blitz: 2, p_week_days: 5 });
        const new7 = await parent.client.rpc("set_aura_rules", { p_per_unit: 10, p_other: null, p_exam_bonus: 5, p_week_goal: 20, p_blitz: 2, p_week_days: 5, p_extra_round: 15 });
        const kid7 = await child.client.rpc("set_aura_rules", { p_per_unit: 10, p_other: null, p_exam_bonus: 5, p_week_goal: 20, p_blitz: 2, p_week_days: 5, p_extra_round: 99 });
        const [fsx] = await sql`select stars_extra_round from public.family_settings where family_id = ${familyId}`;
        check("Aura-Regeln: Betrag für Extra-Schwung einstellbar (Standard 10), alte App (6 Werte) geht weiter, Kind darf nicht",
          !old6.error && !new7.error && !!kid7.error && fsx.stars_extra_round === 15, { old6: old6.error, new7: new7.error, fsx });
        const ex = await prep("Mathe");
        type XT = { idx: number; question: string; outcome: string | null; batch: number };
        const xt = (action: string, extra: Record<string, unknown> = {}) => call("task", { action, session_id: ex.id, ...extra }, child.token);
        const ans = (q: string) => String(2 * Number(/Testaufgabe (\d+)/.exec(q)?.[1] ?? 0) + 3);
        const extraRows = async () => (await sql`select count(*)::int as n, coalesce(sum(stars), 0)::int as s from public.star_ledger where session_id = ${ex.id} and kind = 'extra_round'`)[0];
        const early = await xt("more");
        check("Extra-Schwung: erst wenn alle Aufgaben erledigt sind", early.status === 409, early.data);
        await xt("check", { idx: 1, answer: "1" });
        await xt("reveal", { idx: 1 });
        for (const t of (ex.tasks as unknown as XT[]).slice(1)) await xt("check", { idx: t.idx, answer: ans(t.question) });
        const st0 = await xt("state");
        const e0 = st0.data.extra as { rounds: number; max: number; offer: boolean; stars: number };
        check("Extra-Schwung: nach der letzten Aufgabe Angebot mit Aura-Betrag", st0.data.done === true && e0.offer === true && e0.stars === 15 && e0.rounds === 0 && e0.max === 3, st0.data);
        let total = (st0.data.tasks as XT[]).length;
        for (let round = 1; round <= 3; round++) {
          const m = await xt("more");
          const all = m.data.tasks as XT[];
          const fresh = all.filter((t) => t.batch === round);
          const [ss] = await sql`select status, extra_rounds from public.sessions where id = ${ex.id}`;
          check(`Extra-Schwung ${round}: 3 neue ähnliche Aufgaben im selben Ablauf, Einheit wieder offen`,
            m.status === 200 && all.length === total + 3 && fresh.length === 3 && fresh.every((t) => t.question.startsWith(`Extra ${round}`) && t.outcome === null) &&
            ss.status === "started" && ss.extra_rounds === round && (round > 1 || fresh[0].question.includes("(Fehler-Typ)")), { m: m.data, ss });
          if (round === 1) {
            const again = await xt("more");
            check("Extra-Schwung: doppelt angetippt → kein zweiter Schwung", again.status === 409 && ((await xt("state")).data.tasks as XT[]).length === total + 3, again.data);
          }
          total += 3;
          const before = await extraRows();
          await xt("check", { idx: fresh[0].idx, answer: ans(fresh[0].question) });
          await xt("check", { idx: fresh[1].idx, answer: "1" });
          const mid = await extraRows();
          check(`Extra-Schwung ${round}: noch keine Aura, solange nicht alle Aufgaben bearbeitet sind`, mid.n === before.n, { before, mid });
          await xt("reveal", { idx: fresh[1].idx });
          const last = await xt("check", { idx: fresh[2].idx, answer: ans(fresh[2].question) });
          const after = await extraRows();
          check(`Extra-Schwung ${round}: abgeschlossen → +15 Aura, einmal`, last.data.extra_booked === 15 && after.n === round && after.s === 15 * round, { last: last.data, after });
        }
        const stEnd = await xt("state");
        const more4 = await xt("more");
        await xt("check", { idx: 1, answer: "7" });
        const rows = await extraRows();
        check("Extra-Schwünge: höchstens 3, danach kein Angebot mehr; keine Doppelbuchung",
          (stEnd.data.extra as { offer: boolean }).offer === false && more4.status === 409 && rows.n === 3 && rows.s === 45, { stEnd: stEnd.data.extra, more4: more4.data, rows });
        const ex2 = await prep("Chemie");
        for (const t of ex2.tasks as unknown as XT[]) await call("task", { action: "check", session_id: ex2.id, idx: t.idx, answer: ans(t.question) }, child.token);
        const no = await call("task", { action: "no_more", session_id: ex2.id }, child.token);
        const st2 = await call("task", { action: "state", session_id: ex2.id }, child.token);
        const [s2] = await sql`select extra_declined, extra_rounds from public.sessions where id = ${ex2.id}`;
        check("„Nein, Schluss für heute“: kein Angebot mehr, keine Extra-Aura", no.data.ok === true && s2.extra_declined === true && s2.extra_rounds === 0 &&
          (st2.data.extra as { offer: boolean }).offer === false, { s2, st2: st2.data.extra });
        const doneX = await call("complete", { session_id: ex.id, summary: "Ich habe gelernt, wie man beim Plusrechnen weiterzählt." }, child.token);
        const pSess = await parent.client.from("sessions").select("extra_rounds").eq("id", ex.id).single();
        check("Extra-Schwünge: Zusammenfassung danach wie bisher; Eltern sehen die Zahl der Extra-Schwünge", doneX.data.ok === true && pSess.data?.extra_rounds === 3, { doneX: doneX.data, pSess });
        const kidLedger = await child.client.from("star_ledger").select("kind, stars").eq("session_id", ex.id).eq("kind", "extra_round");
        check("Extra-Schwünge: Kind sieht die Buchungen im Aura-Verlauf", (kidLedger.data ?? []).length === 3, kidLedger);
        await call("session", { action: "abandon", session_id: ex2.id }, child.token);
        await parent.client.from("child_settings").update({ stars_enabled: false }).eq("child_id", childId);
      }
      // --- Aufgaben pro Einheit (Familie, Standard 4, 3–10) ---
      {
        const [fs0] = await sql`select tasks_per_unit from public.family_settings where family_id = ${familyId}`;
        const set5 = await parent.client.from("family_settings").update({ tasks_per_unit: 5 }).eq("family_id", familyId).select("tasks_per_unit");
        const bad = await parent.client.from("family_settings").update({ tasks_per_unit: 11 }).eq("family_id", familyId).select("tasks_per_unit");
        const p2set = await parent2.client.from("family_settings").update({ tasks_per_unit: 9 }).eq("family_id", familyId).select("tasks_per_unit");
        const kidSet = await child.client.from("family_settings").update({ tasks_per_unit: 9 }).eq("family_id", familyId).select("tasks_per_unit");
        const five = await prep("Chemie");
        check("Aufgaben pro Einheit: Standard 4, Hauptkonto stellt 5 ein → 5 Aufgaben; 11 abgelehnt; andere dürfen nicht",
          fs0.tasks_per_unit === 4 && (set5.data ?? []).length === 1 && !!bad.error && (p2set.data ?? []).length === 0 && (kidSet.data ?? []).length === 0 && five.tasks.length === 5,
          { fs0, set5: set5.data, bad: bad.error?.message, p2set: p2set.data, kidSet: kidSet.data, n: five.tasks.length });
        await call("session", { action: "abandon", session_id: five.id }, child.token);
        await parent.client.from("family_settings").update({ tasks_per_unit: 4 }).eq("family_id", familyId);
      }
      // --- Versionsabgleich und Abschluss (DECISIONS 118 f.): Fall vom 10.12.2026 nachgestellt ---
      {
        const raw = await fetch(`${API_URL}/functions/v1/api/today`, {
          method: "POST", headers: { "content-type": "application/json", apikey: ANON, authorization: `Bearer ${child.token}` }, body: "{}",
        });
        const rj = await raw.json();
        check("Version: alte App (ohne Versions-Header) → 426, neu laden", raw.status === 426 && rj.reload === true && String(rj.error).includes("wird aktualisiert") && !String(rj.error).includes("schließen"), rj);
        const vst = await call("session", { action: "start", subject: "Geschichte", struggle: "Ich verstehe Plusrechnen nicht ganz" }, child.token);
        const vid = (vst.data.session as { id: string }).id;
        await call("explain", { session_id: vid }, child.token);
        await call("generate_tasks", { session_id: vid }, child.token);
        const vt = (action: string, extra: Record<string, unknown> = {}) => call("task", { action, session_id: vid, ...extra }, child.token);
        await vt("check", { idx: 1, answer: "5" });
        await vt("check", { idx: 2, answer: "1" });
        await vt("check", { idx: 2, answer: "2" });
        await vt("check", { idx: 3, answer: "9" });
        await vt("check", { idx: 4, answer: "11" });
        const summary = "Ich habe gelernt, wie man beim Plusrechnen weiterzählt.";
        const early = await call("complete", { session_id: vid, summary }, child.token);
        check("Abschluss: Aufgabe 2 erst zweimal falsch (alte App hielt sie für erledigt) → verständliche Meldung mit der offenen Aufgabe",
          early.status === 409 && early.data.open_idx === 2 && String(early.data.error) === "Aufgabe 2 ist noch offen – ich bring dich hin.", early.data);
        await vt("reveal", { idx: 2 });
        // Status nicht nachgezogen (z. B. alte App, Abbruch mittendrin) – Serverlogik sagt: alles erledigt
        await sql`update public.sessions set status = 'started' where id = ${vid}`;
        const healed = await call("complete", { session_id: vid, summary }, child.token);
        const [vs] = await sql`select status from public.sessions where id = ${vid}`;
        check("Abschluss: alles erledigt, Status noch „started“ → selbst nachgezogen und abgeschlossen", healed.status === 200 && healed.data.ok === true && vs.status === "completed", { healed: healed.data, vs });
      }
      await parent.client.from("family_settings").update({ monthly_ai_budget_usd: 20, ai_price_table: table }).eq("family_id", familyId);
    }
  }

  // --- Anders gelernt (docs/DECISIONS.md 104): eigenes Kind, damit die Tage frei sind ---
  {
    const olMail = `it-ol-${stamp}@example.com`;
    const olCreated = await call("family_admin", { action: "create_child", display_name: "Kind OL", grade: 7, email: olMail, password: pw }, parent.token);
    const olId = String(olCreated.data.id);
    const ol = await signIn(olMail, pw);
    await parent.client.from("child_settings").update({ stars_enabled: true }).eq("child_id", olId);
    await sql`update public.family_settings set week_goal_days = 1, stars_other = null where family_id = ${familyId}`;
    const t0 = await call("today", {}, ol.token);
    const opt0 = t0.data.other_options as { today: boolean; yesterday: boolean } | undefined;
    check("Anders gelernt: heute und gestern möglich", opt0?.today === true && opt0?.yesterday === true, t0.data.other_options);
    const short = await call("other_learning", { kind: "tutoring", day: "today", note: "Nachhilfe gehabt" }, ol.token);
    check("Anders gelernt: Pflichtsatz unter 3 Wörtern abgelehnt, nichts gespeichert", short.status === 200 && short.data.ok === false &&
      Number((await sql`select count(*)::int as n from public.other_learning where child_id = ${olId}`)[0].n) === 0, short.data);
    const before = await call("other_learning", { kind: "tutoring", day: "vorgestern", note: "Brüche multiplizieren geübt" }, ol.token);
    check("Anders gelernt: vorgestern nicht möglich", before.status === 400, before);
    const asParent = await call("other_learning", { kind: "tutoring", day: "today", note: "Brüche multiplizieren geübt" }, parent.token);
    check("Anders gelernt: nur mit Kinderkonto", asParent.status === 403, asParent);
    const direct = await ol.client.from("other_learning").insert({ child_id: olId, date: "2026-01-01", kind: "other", note: "direkt in die Tabelle" }).select("id");
    check("Anders gelernt: Kind kann nicht direkt in die Tabelle schreiben", !!direct.error, direct.data);

    const a = await call("other_learning", { kind: "tutoring", day: "today", note: "Brüche multiplizieren geübt" }, ol.token);
    const sa = a.data.stars as { balance: number; credited: { other?: number; week_goal?: number } } | undefined;
    check("Anders gelernt: Tag zählt sofort (Serie 1, heute geschafft), Aura wie eine Einheit plus Wochenziel",
      a.data.ok === true && a.data.streak === 1 && a.data.done_today === true && a.data.today_state === "done" &&
      sa?.credited?.other === 10 && sa?.credited?.week_goal === 20 && sa?.balance === 30, a.data);
    check("Anders gelernt: Aura-Form zählt den Tag", typeof a.data.aura_form === "number" && (t0.data.today_state !== "none" || (a.data.aura_form as number) > 0), { t0: t0.data.today_state, form: a.data.aura_form });
    const again = await call("other_learning", { kind: "parents", day: "today", note: "Noch einmal mit Papa geübt" }, ol.token);
    check("Anders gelernt: höchstens ein Eintrag pro Tag", again.data.ok === false && Number((await sql`select count(*)::int as n from public.other_learning where child_id = ${olId}`)[0].n) === 1, again.data);
    const y = await call("other_learning", { kind: "exam", day: "yesterday", note: "Für die Mathearbeit Vokabeln gelernt" }, ol.token);
    check("Anders gelernt: gestern nachtragen hält die Serie (Serie 2)", y.data.ok === true && y.data.streak === 2 &&
      (y.data.stars as { credited: { other?: number } })?.credited?.other === 10, y.data);
    const t1 = await call("today", {}, ol.token);
    const opt1 = t1.data.other_options as { today: boolean; yesterday: boolean } | undefined;
    const entries1 = (t1.data.other_entries ?? []) as { kind: string; note: string }[];
    check("Anders gelernt: danach für heute und gestern nichts mehr möglich, beide Einträge auf der Startseite",
      opt1?.today === false && opt1?.yesterday === false && entries1.length === 2, { opt1, entries1 });
    const balanceBefore = (t1.data.stars as { balance: number }).balance;

    // Eltern sehen die Einträge und nehmen den heutigen zurück: Tag zählt nicht mehr, Gegenbuchung
    const seen = await parent.client.from("other_learning").select("id, date, kind, note, status").eq("child_id", olId).order("date", { ascending: false });
    check("Anders gelernt: Eltern sehen beide Einträge", (seen.data ?? []).length === 2 && seen.data?.[0].note === "Brüche multiplizieren geübt", seen);
    const rev = await parent.client.rpc("revoke_other_learning", { p_id: seen.data?.[0].id });
    const kidRev = await ol.client.rpc("revoke_other_learning", { p_id: seen.data?.[1].id });
    check("Anders gelernt: Kind kann nicht zurücknehmen", !!kidRev.error, kidRev.data);
    const t2 = await call("today", {}, ol.token);
    const [revRow] = await sql`select status, revoked_by from public.other_learning where id = ${String(seen.data?.[0].id)}`;
    const [revSum] = await sql`select coalesce(sum(stars), 0)::int as n from public.star_ledger where other_learning_id = ${String(seen.data?.[0].id)}`;
    check("Anders gelernt: Zurücknehmen – Tag zählt nicht mehr, Aura per Gegenbuchung ausgeglichen, nichts gelöscht",
      rev.data === "revoked" && t2.data.done_today === false && t2.data.streak === 1 && revRow?.status === "revoked" && revSum.n === 0 &&
      (t2.data.stars as { balance: number }).balance === balanceBefore - 30 && (t2.data.other_options as { today: boolean }).today === false,
      { rev, t2: t2.data, revRow, revSum });
    const { data: olDump } = await admin.rpc("backup_dump");
    check("Anders gelernt: in der Sicherung enthalten", ((olDump?.other_learning ?? []) as { child_id: string }[]).filter((r) => r.child_id === olId).length === 2);
    await sql`update public.family_settings set week_goal_days = 5 where family_id = ${familyId}`;
  }


  // --- Wunschvorschläge (docs/DECISIONS.md 120 ff.): eigenes Kind ---
  {
    const wvMail = `it-wv-${stamp}@example.com`;
    const wvCreated = await call("family_admin", { action: "create_child", display_name: "Wunschkind Test", grade: 5, email: wvMail, password: pw }, parent.token);
    const wvId = String(wvCreated.data.id);
    const wv = await signIn(wvMail, pw);
    const [owner] = await sql`select id from public.profiles where family_id = ${familyId} and is_owner`;
    const off = await call("wish_proposal", { title: "Kino" }, wv.token);
    check("Vorschläge: ohne Aura Farming nicht möglich", off.status === 409, off.data);
    await parent.client.from("child_settings").update({ stars_enabled: true }).eq("child_id", wvId);
    await parent.client.from("notify_optin").insert({ parent_id: String(owner.id), child_id: wvId, enabled: true });
    const mailsBefore = (await (await fetch("http://127.0.0.1:8789/sent")).json()) as { subject: string }[];
    const p1 = await call("wish_proposal", { title: "Kinobesuch", emoji: "🎬", note: "https://example.com/film", stars: 300 }, wv.token);
    const p2 = await call("wish_proposal", { title: "Neues Buch", stars: "" }, wv.token);
    const bad = await call("wish_proposal", { title: "" }, wv.token);
    const asParent = await call("wish_proposal", { title: "Elternwunsch" }, parent.token);
    check("Vorschläge: Kind schlägt vor (Titel Pflicht), Eltern können das nicht über die Kind-Route", p1.status === 200 && p2.status === 200 && bad.status === 400 && asParent.status === 403, { p1: p1.data, p2: p2.data, bad: bad.data });
    const mailsAfter = (await (await fetch("http://127.0.0.1:8789/sent")).json()) as { subject: string; textContent: string }[];
    const wishMails = mailsAfter.slice(mailsBefore.length).filter((m) => m.subject.includes("hat einen Wunsch vorgeschlagen"));
    check("Vorschläge: E-Mail an Eltern mit eingeschalteten E-Mails, höchstens eine pro Tag und Kind", p1.data.mailed === true && p2.data.mailed === false && wishMails.length === 1 &&
      wishMails[0].textContent.includes("„Kinobesuch“"), { mailed: [p1.data.mailed, p2.data.mailed], wishMails });
    for (const t of ["Drei", "Vier", "Fünf"]) await call("wish_proposal", { title: t }, wv.token);
    const sixth = await call("wish_proposal", { title: "Sechs" }, wv.token);
    check("Vorschläge: höchstens 5 offene", sixth.status === 409 && String(sixth.data.error).includes("5 Vorschläge"), sixth.data);
    const kidView = await wv.client.from("wish_proposals").select("id, title, status, suggested_stars").order("created_at");
    const kidWishes = await wv.client.from("wishes").select("id").eq("child_id", wvId);
    check("Vorschläge: Kind sieht sie als offen, sie sind noch keine (einlösbaren) Wünsche", (kidView.data ?? []).length === 5 && (kidView.data ?? []).every((r) => r.status === "open") && (kidWishes.data ?? []).length === 0, kidView.data);
    const first = (kidView.data ?? [])[0] as { id: string };
    const kidApprove = await wv.client.rpc("approve_wish_proposal", { p_id: first.id, p_stars: 1, p_title: null, p_emoji: null });
    const kidUpdate = await wv.client.from("wish_proposals").update({ suggested_stars: 1 }).eq("id", first.id).select("id");
    check("Vorschläge: Kind kann nicht selbst freigeben oder den Preis setzen", !!kidApprove.error && (!!kidUpdate.error || (kidUpdate.data ?? []).length === 0), { kidApprove: kidApprove.error?.message, kidUpdate });
    const ok = await parent.client.rpc("approve_wish_proposal", { p_id: first.id, p_stars: 350, p_title: "Kinobesuch mit Popcorn", p_emoji: "🍿" });
    const declined = await parent.client.rpc("decline_wish_proposal", { p_id: (kidView.data ?? [])[1].id, p_message: "Bücher kaufen wir so." });
    const t1 = await call("today", {}, wv.token);
    const news = (t1.data.wish_news ?? []) as { title: string; stars: number }[];
    check("Vorschläge: Freigabe mit Elternpreis → normaler Wunsch, Hinweis beim Kind", !ok.error && declined.data === "declined" &&
      news.length === 1 && news[0].title === "Kinobesuch mit Popcorn" && news[0].stars === 350, { ok, declined, news });
    const redeem = await wv.client.rpc("redeem_wish", { p_wish: ok.data });
    check("Vorschläge: freigegebener Wunsch ist ein ganz normaler Wunsch (einlösbar, sobald genug Aura da ist)", !!redeem.error && String(redeem.error.message).includes("not enough"), redeem.error);
    await wv.client.rpc("mark_proposals_seen");
    const t2 = await call("today", {}, wv.token);
    const decl = await wv.client.from("wish_proposals").select("decline_message, hidden").eq("status", "declined").single();
    await wv.client.rpc("hide_wish_proposal", { p_id: (kidView.data ?? [])[1].id });
    const [hidden] = await sql`select hidden, status from public.wish_proposals where id = ${(kidView.data ?? [])[1].id}`;
    check("Vorschläge: Hinweis nur einmal; Ablehnung mit Nachricht sichtbar, ausblendbar, nichts gelöscht",
      ((t2.data.wish_news ?? []) as unknown[]).length === 0 && decl.data?.decline_message === "Bücher kaufen wir so." && hidden.hidden === true && hidden.status === "declined",
      { t2: t2.data.wish_news, decl: decl.data, hidden });
    const { data: wvDump } = await admin.rpc("backup_dump");
    check("Vorschläge: in der Sicherung enthalten", ((wvDump?.wish_proposals ?? []) as { child_id: string }[]).filter((r) => r.child_id === wvId).length === 5);
  }

  // --- Aura-Regeln und Aura nachtragen (docs/DECISIONS.md 112 f.): eigenes Kind, eigenes drittes Elternteil ---
  {
    const berlin = (d = 0) => new Date(Date.now() + d * 86400000).toLocaleDateString("en-CA", { timeZone: "Europe/Berlin" });
    const [owner] = await sql`select id, display_name from public.profiles where family_id = ${familyId} and is_owner`;
    const p3Mail = `it-parent3-${stamp}@example.com`;
    const p3 = await call("family_admin", { action: "create_parent", display_name: "Elternteil C", email: p3Mail, password: pw }, parent.token);
    const parent3 = await signIn(p3Mail, pw);
    const ntMail = `it-nt-${stamp}@example.com`;
    const ntCreated = await call("family_admin", { action: "create_child", display_name: "Kind NT", grade: 5, email: ntMail, password: pw }, parent.token);
    const ntId = String(ntCreated.data.id);
    const nt = await signIn(ntMail, pw);
    await call("family_admin", { action: "set_manager", child_id: ntId, parent_id: String(p3.data.id), manages: false }, parent.token);
    const [p3m] = await sql`select count(*)::int as n from public.child_managers where parent_id = ${String(p3.data.id)} and active`;
    check("Aura-Regeln: drittes Elternteil verwaltet kein Kind", p3.status === 200 && p3m.n === 0, { p3, p3m });

    // Regeln: nur Eltern, die mindestens ein Kind verwalten; nur über set_aura_rules
    const rules = { p_per_unit: 10, p_other: null, p_exam_bonus: 5, p_week_goal: 20, p_blitz: 2, p_week_days: 1 };
    const p3Rules = await parent3.client.rpc("set_aura_rules", { ...rules, p_per_unit: 99 });
    const kidRules = await nt.client.rpc("set_aura_rules", { ...rules, p_per_unit: 99 });
    const direct = await parent.client.from("family_settings").update({ stars_per_unit: 99 }).eq("family_id", familyId).select("family_id");
    const bad = await parent.client.rpc("set_aura_rules", { ...rules, p_week_days: 9 });
    const good = await parent.client.rpc("set_aura_rules", rules);
    const [fs] = await sql`select stars_per_unit, stars_other, week_goal_days from public.family_settings where family_id = ${familyId}`;
    check("Aura-Regeln: Elternteil ohne verwaltetes Kind und Kind dürfen nicht ändern", !!p3Rules.error && !!kidRules.error, { p3Rules, kidRules });
    check("Aura-Regeln: kein direktes Schreiben mehr, ungültige Werte abgelehnt", (direct.data ?? []).length === 0 && !!bad.error, { direct, bad });
    check("Aura-Regeln: verwaltendes Elternteil ändert (gilt sofort)", !good.error && fs.stars_per_unit === 10 && fs.stars_other === null && fs.week_goal_days === 1, { good, fs });

    // Nachtragen: Rechte und Prüfungen
    const base = { child_id: ntId, date: berlin(), stars: 30, reason: "Nachhilfe Mathe", learn: true };
    const off = await call("aura_manual", base, parent.token);
    check("Nachtragen: ohne Aura Farming abgelehnt", off.status === 409, off);
    await parent.client.from("child_settings").update({ stars_enabled: true }).eq("child_id", ntId);
    const asKid = await call("aura_manual", base, nt.token);
    const asP3 = await call("aura_manual", base, parent3.token);
    check("Nachtragen: Kind und nicht verwaltendes Elternteil dürfen nicht", asKid.status === 403 && asP3.status === 403, { asKid, asP3 });
    const future = await call("aura_manual", { ...base, date: berlin(2) }, parent.token);
    check("Nachtragen: Datum in der Zukunft abgelehnt", future.status === 400 && String(future.data.error).includes("vergangene Tage"), future);
    const tooMuch = await call("aura_manual", { ...base, stars: 501 }, parent.token);
    const noReason = await call("aura_manual", { ...base, reason: " " }, parent.token);
    const kidInsert = await nt.client.from("star_ledger").insert({ child_id: ntId, date: berlin(), stars: 500, kind: "manual", reason: "selbst" }).select("id");
    check("Nachtragen: Betrag über 500, fehlender Grund und direktes Schreiben abgelehnt, nichts gebucht",
      tooMuch.status === 400 && noReason.status === 400 && !!kidInsert.error &&
      Number((await sql`select count(*)::int as n from public.star_ledger where child_id = ${ntId}`)[0].n) === 0, { tooMuch, noReason, kidInsert: kidInsert.error });

    // Lerntag-Häkchen: Tag zählt für Serie, Aura-Form, Wochenziel
    const t0 = await call("today", {}, nt.token);
    const m1 = await call("aura_manual", base, parent.token);
    const t1 = await call("today", {}, nt.token);
    check("Nachtragen mit Lerntag: Tag zählt (Serie 1, heute geschafft, Form steigt), Aura + Wochenziel",
      m1.status === 200 && m1.data.learn === "added" && m1.data.week_goal === 20 && t1.data.done_today === true && t1.data.streak === 1 &&
      (t1.data.aura_form as number) >= (t0.data.aura_form as number) && (t1.data.stars as { balance: number }).balance === 50, { m1: m1.data, t1: t1.data });
    const m2 = await call("aura_manual", { ...base, stars: 5, reason: "Referat gehalten" }, parent.token);
    const t2 = await call("today", {}, nt.token);
    check("Nachtragen: keine doppelte Tagesbuchung, wenn der Tag schon zählt", m2.data.learn === "already" &&
      Number((await sql`select count(*)::int as n from public.other_learning where child_id = ${ntId} and status = 'active'`)[0].n) === 1 &&
      (t2.data.stars as { balance: number }).balance === 55, { m2: m2.data, t2: t2.data.stars });
    const m3 = await call("aura_manual", { ...base, date: berlin(-1), stars: 7, reason: "Vokabeln mit Oma", learn: false }, parent.token);
    const t3 = await call("today", {}, nt.token);
    const m4 = await call("aura_manual", { ...base, date: berlin(-1), stars: 8, reason: "Nachhilfe Englisch" }, parent.token);
    const t4 = await call("today", {}, nt.token);
    check("Nachtragen: ohne Häkchen zählt der Tag nicht, mit Häkchen schon (Serie 1 → 2)",
      m3.data.learn === "no" && t3.data.streak === 1 && m4.data.learn === "added" && t4.data.streak === 2, { t3: t3.data.streak, t4: t4.data.streak });
    const old = await call("aura_manual", { ...base, date: "2025-03-03", stars: 3, reason: "Lesewettbewerb", learn: false }, parent.token);
    check("Nachtragen: weit zurückliegendes Datum geht", old.status === 200, old);

    // Kind: Hinweis beim Öffnen, Verlauf mit Name und Grund, gesehen markieren
    const notes = (t4.data.aura_notes ?? []) as { stars: number; reason: string; by: string }[];
    check("Nachtragen: Kind bekommt einen Hinweis mit Name und Grund", notes.length >= 4 && notes.some((n) => n.stars === 30 && n.reason === "Nachhilfe Mathe" && n.by === owner.display_name), notes);
    const hist = await nt.client.rpc("my_aura_history", { p_limit: 30 });
    const hm = ((hist.data ?? []) as { kind: string; stars: number; reason: string; by_name: string }[]).filter((r) => r.kind === "manual");
    check("Nachtragen: im Aura-Verlauf des Kindes mit Name und Grund", hm.length === 5 && hm.some((r) => r.stars === 30 && r.by_name === owner.display_name && r.reason === "Nachhilfe Mathe"), hist);
    const otherHist = await child.client.rpc("my_aura_history", { p_limit: 30 });
    check("Nachtragen: Verlauf nur die eigenen Buchungen", !((otherHist.data ?? []) as { reason: string | null }[]).some((r) => r.reason === "Nachhilfe Mathe"), otherHist.data);
    await nt.client.rpc("mark_aura_seen");
    const t5 = await call("today", {}, nt.token);
    check("Nachtragen: nach „Super, danke!“ kein Hinweis mehr", ((t5.data.aura_notes ?? []) as unknown[]).length === 0, t5.data.aura_notes);

    // Zurücknehmen: nur verwaltende Eltern, per Gegenbuchung; Lerntag fällt weg; idempotent
    const [mRow] = await sql`select id, other_learning_id from public.star_ledger where child_id = ${ntId} and kind = 'manual' and stars = 30`;
    const kidRev = await nt.client.rpc("revoke_manual_aura", { p_id: mRow.id });
    const p3Rev = await parent3.client.rpc("revoke_manual_aura", { p_id: mRow.id });
    check("Zurücknehmen: Kind und nicht verwaltendes Elternteil dürfen nicht", !!kidRev.error && !!p3Rev.error, { kidRev, p3Rev });
    const rev1 = await parent.client.rpc("revoke_manual_aura", { p_id: mRow.id });
    const rev2 = await parent.client.rpc("revoke_manual_aura", { p_id: mRow.id });
    const t6 = await call("today", {}, nt.token);
    const [revCount] = await sql`select count(*)::int as n, coalesce(sum(stars), 0)::int as s from public.star_ledger where revokes = ${mRow.id} and kind = 'manual_revoke'`;
    const [olRow] = await sql`select status from public.other_learning where id = ${mRow.other_learning_id}`;
    const [all] = await sql`select count(*)::int as n from public.star_ledger where child_id = ${ntId} and kind = 'manual'`;
    check("Zurücknehmen: Gegenbuchung −30 (einmal), Lerntag zurückgenommen samt Wochenziel (heute zählt nicht mehr), nichts gelöscht",
      rev1.data === "revoked" && rev2.data === "revoked" && revCount.n === 1 && revCount.s === -30 && olRow?.status === "revoked" && all.n === 5 &&
      (t6.data.stars as { balance: number }).balance === 55 + 7 + 8 + Number(m4.data.week_goal ?? 0) + 3 - 30 - 20 && t6.data.done_today === false && t6.data.streak === 1,
      { rev1, revCount, olRow, t6: t6.data });
    const overview = await parent.client.from("star_ledger").select("id, reason").eq("kind", "manual").eq("child_id", ntId);
    const p3See = await parent3.client.from("star_ledger").select("id").eq("kind", "manual").eq("child_id", ntId);
    check("Nachtragen: Eltern der Familie sehen die Liste", (overview.data ?? []).length === 5 && (p3See.data ?? []).length === 5, { overview, p3See });
    const { data: dump } = await admin.rpc("backup_dump");
    check("Nachtragen: in der Sicherung enthalten", ((dump?.star_ledger ?? []) as { child_id: string; kind: string }[]).filter((r) => r.child_id === ntId && r.kind === "manual").length === 5);
    await sql`update public.family_settings set week_goal_days = 5 where family_id = ${familyId}`;
  }

  // Eigenes Passwort ändern (Elternkonto)
  const newPw = pw + "-neu";
  const wrongOld = await call("family_admin", { action: "change_own_password", old_password: "falsch-falsch", password: newPw }, parent.token);
  check("Eigenes Passwort: falsches bisheriges Passwort abgelehnt", wrongOld.status === 403, wrongOld);
  const tooShort = await call("family_admin", { action: "change_own_password", old_password: pw, password: "kurz" }, parent.token);
  check("Eigenes Passwort: neues unter 8 Zeichen abgelehnt", tooShort.status === 400, tooShort);
  const asChildPw = await call("family_admin", { action: "change_own_password", old_password: pw, password: newPw }, child.token);
  check("Eigenes Passwort: Kind darf diese Aktion nicht", asChildPw.status === 403, asChildPw);
  const changed = await call("family_admin", { action: "change_own_password", old_password: pw, password: newPw }, parent.token);
  check("Eigenes Passwort: Änderung mit richtigem bisherigen Passwort", changed.status === 200, changed);
  const probe = createClient(API_URL, ANON, { auth: { persistSession: false, autoRefreshToken: false } });
  const withNew = await probe.auth.signInWithPassword({ email: parentMail, password: newPw });
  const withOld = await probe.auth.signInWithPassword({ email: parentMail, password: pw });
  check("Eigenes Passwort: Anmeldung mit neuem klappt, mit altem nicht", !withNew.error && !!withOld.error, { neu: withNew.error?.message, alt: withOld.error?.message });
  const pwRpc = await parent.client.rpc("check_own_password", { p_user: crypto.randomUUID(), p_password: "x" });
  check("Eigenes Passwort: Prüffunktion für Nutzer nicht aufrufbar", !!pwRpc.error, pwRpc.data);
} catch (e) {
  failed++;
  console.log(`FAIL Abbruch – ${e instanceof Error ? e.message : String(e)}`);
} finally {
  await sql.end();
}

console.log(`\n${passed} OK, ${failed} fehlgeschlagen`);
if (failed) Deno.exit(1);
