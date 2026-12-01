// beste.schule: echte Antworten abrufen und anonymisiert als Fixtures ablegen (SPEC 6.1, CLAUDE.md „Externe Schnittstellen nie raten“).
//
// - Token aus ~/.config/lernkonto/beste-schule.env (BESTE_SCHULE_TOKEN=…), nie aus dem Repo, nie ausgegeben.
// - Nur GET-Routen aus der festen Liste unten. Keine Noten, keine Fehlzeiten, keine Benachrichtigungen,
//   kein /me/logout (würde den Token ungültig machen).
// - Rohantworten nur lokal in ~/.cache/lernkonto/beste-schule-raw/ (außerhalb von OneDrive, nicht im Repo).
// - Anonymisierte Kopien nach supabase/functions/_shared/fixtures/beste-schule/ (öffentliches Repo!):
//   Personen komplett ersetzt, Freitexte ersetzt, IDs konsistent umnummeriert, E-Mails/Telefonnummern entfernt.
//
// Aufruf: deno run --allow-net --allow-read --allow-write --allow-env scripts/discover-beste-schule.ts

const HOME = Deno.env.get("HOME")!;
const TOKEN_FILE = `${HOME}/.config/lernkonto/beste-schule.env`;
const RAW_DIR = `${HOME}/.cache/lernkonto/beste-schule-raw`;
const FIXTURE_DIR = decodeURIComponent(new URL("../supabase/functions/_shared/fixtures/beste-schule/", import.meta.url).pathname);
const BASE = "https://beste.schule/api";

// --offline: nichts abrufen, nur die lokalen Rohdaten neu anonymisieren
const OFFLINE = Deno.args.includes("--offline");
let token = "";
if (!OFFLINE) {
  const envText = await Deno.readTextFile(TOKEN_FILE);
  token = envText.match(/^\s*BESTE_SCHULE_TOKEN\s*=\s*["']?([^"'\s]+)["']?\s*$/m)?.[1] ?? "";
  if (token.length < 20) throw new Error(`Kein Token in ${TOKEN_FILE} gefunden (Zeile BESTE_SCHULE_TOKEN=…).`);
}

// ---------------------------------------------------------------- Abruf (nur Allowlist)
const FORBIDDEN = /grade|absence|notification|announcement|logout|certificate|collection|guardian|payment|report|^\/notes\b|^\/me\b|^\/user\b|^\/users\b/i;

async function get(path: string): Promise<{ status: number; body: unknown }> {
  const pathOnly = path.split("?")[0];
  if (FORBIDDEN.test(pathOnly)) throw new Error(`Route nicht erlaubt: ${pathOnly}`);
  const res = await fetch(`${BASE}${path}`, { headers: { Accept: "application/json", Authorization: `Bearer ${token}` } });
  const text = await res.text();
  let body: unknown = text;
  try {
    body = JSON.parse(text);
  } catch { /* kein JSON */ }
  await new Promise((r) => setTimeout(r, 300)); // freundlich zum Server
  return { status: res.status, body };
}

function berlinDate(offsetDays = 0): string {
  const d = new Date(Date.now() + offsetDays * 86400000);
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Berlin" }).format(d);
}
function isoWeek(dateStr: string): string {
  const d = new Date(`${dateStr}T12:00:00Z`);
  const day = (d.getUTCDay() + 6) % 7;
  d.setUTCDate(d.getUTCDate() - day + 3);
  const firstThursday = new Date(Date.UTC(d.getUTCFullYear(), 0, 4));
  const week = 1 + Math.round(((d.getTime() - firstThursday.getTime()) / 86400000 - 3 + ((firstThursday.getUTCDay() + 6) % 7)) / 7);
  return `${d.getUTCFullYear()}-${String(week).padStart(2, "0")}`;
}

const from = berlinDate(-7);
const to = berlinDate(21);
const range = `${from},${to}`;
const results: Record<string, { status: number; body: unknown }> = {};

if (OFFLINE) {
  for await (const e of Deno.readDir(RAW_DIR)) {
    if (e.name.endsWith(".json")) results[e.name.slice(0, -5)] = JSON.parse(await Deno.readTextFile(`${RAW_DIR}/${e.name}`));
  }
} else {
results["students"] = await get(`/students?include=metaGroups,groups`);
const students = ((results["students"].body as { data?: { id: number }[] })?.data ?? []);
if (results["students"].status !== 200) {
  console.log(`students: HTTP ${results["students"].status} – Token ungültig oder ohne Rechte. Abbruch.`);
  Deno.exit(1);
}

results["subjects"] = await get(`/subjects`);
results["years"] = await get(`/years`);
results["intervals"] = await get(`/intervals`);
results["types-journal-notes"] = await get(`/types/journal-notes`);
results["time-table-times-current"] = await get(`/time-table-times/current`);

for (const [i, s] of students.entries()) {
  const k = `student${i + 1}`;
  const f = `filter[student]=${s.id}`;
  results[`${k}-time-tables-current`] = await get(`/time-tables/current?${f}&include=lessons.times`);
  results[`${k}-journal-days`] = await get(`/journal/days?${f}&filter[range]=${range}&include=lessons,notes.type&append=no_school&sort=date`);
  results[`${k}-journal-weeks`] = await get(`/journal/weeks?${f}&filter[range]=${range}&include=days,days.notes,days.notes.type&append=week_types`);
  results[`${k}-journal-week-current`] = await get(`/journal/weeks/${isoWeek(berlinDate(0))}?${f}&include=days.lessons,days.notes.type`);
  results[`${k}-journal-lessons`] = await get(`/journal/lessons?${f}&filter[range]=${range}&include=notes.type&per_page=100`);
  results[`${k}-substitution-days`] = await get(`/substitution-plans/days?${f}&filter[range]=${range}`);
}
results["substitution-days-school"] = await get(`/substitution-plans/days?filter[range]=${range}&include=lessons,subject,notes&per_page=100`);

// ---------------------------------------------------------------- Rohdaten lokal sichern
await Deno.mkdir(RAW_DIR, { recursive: true });
for (const [name, r] of Object.entries(results)) {
  await Deno.writeTextFile(`${RAW_DIR}/${name}.json`, JSON.stringify(r, null, 2));
}
}
const students = ((results["students"]?.body as { data?: unknown[] })?.data ?? []);

// ---------------------------------------------------------------- Anonymisieren
const PERSON_KEYS = /^(students?|teachers?|guardians?|users?|persons?|people|author|creator|created_by|updated_by|owner|parent|child|contact)$/i;
const KEEP_STRING_KEYS = new Set([
  "date", "from", "to", "start", "end", "starts_at", "ends_at", "created_at", "updated_at", "deleted_at", "time", "begin",
  "status", "type", "kind", "weekday", "week", "weeks", "week_type", "week_types", "nr", "period", "slot",
  "local_id", "short", "short_name", "abbreviation", "subject", "subject_name", "name_short", "color", "colour",
  "version", "level", "meta", "category", "model", "notable_type", "range", "year", "label",
]);
const DATE_LIKE = /^\d{4}-\d{2}-\d{2}([ T]\d{2}:\d{2}(:\d{2})?(\.\d+)?(Z|[+-]\d{2}:?\d{2})?)?$|^\d{2}:\d{2}(:\d{2})?$/;
const idMap = new Map<string, number>();
let nextId = 1000;
const fakeId = (v: number | string) => {
  const k = String(v);
  if (!idMap.has(k)) idMap.set(k, nextId++);
  return idMap.get(k)!;
};
let textNr = 0;

// Objekte, deren `name` ein Fach/Raum/Typ/Gruppe ist (kein Mensch): erkennbar am Elternschlüssel.
const NON_PERSON_CONTEXT = /^(subjects?|rooms?|type|types|intervals?|years?|times?|lessons?|days?|weeks?|data|time_tables?|tags?)$/i;
// Klassen-/Kursbezeichnungen (z. B. „6b“, Kurskürzel) und Schule: konsistent durch Platzhalter ersetzt,
// damit der Parser Gruppen weiter zuordnen kann, ohne dass Klasse oder Schule im öffentlichen Repo stehen.
const GROUP_CONTEXT = /^(groups?|meta_groups|metaGroups|school|schools)$/i;
const groupMap = new Map<string, string>();
const fakeGroup = (v: string) => {
  if (!groupMap.has(v)) groupMap.set(v, `G${groupMap.size + 1}`);
  return groupMap.get(v)!;
};

function anon(value: unknown, key = "", parentKey = "", inPerson = false): unknown {
  if (Array.isArray(value)) return value.map((v) => anon(v, key, parentKey, inPerson));
  if (value && typeof value === "object") {
    const obj = value as Record<string, unknown>;
    const person = inPerson || PERSON_KEYS.test(key) || "forename" in obj || "birthday" in obj || "email" in obj;
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(obj)) out[k] = anon(v, k, key, person);
    return out;
  }
  if (typeof value === "number") {
    if (/(^id$|_id$|Id$)/.test(key)) return fakeId(value);
    return value;
  }
  if (typeof value === "string") {
    if (/@/.test(value) || (!DATE_LIKE.test(value) && /\+?\d[\d\s/-]{7,}\d/.test(value))) return "«entfernt»";
    if (/(^id$|_id$|Id$)/.test(key) && /^\d+$/.test(value)) return String(fakeId(value));
    if (inPerson) return DATE_LIKE.test(value) ? "2000-01-01" : `«Person-${key}»`;
    if (GROUP_CONTEXT.test(parentKey) && (key === "local_id" || key === "name" || key === "short")) return fakeGroup(value);
    if (GROUP_CONTEXT.test(parentKey) && !DATE_LIKE.test(value) && key !== "type" && key !== "meta") return `«Text ${++textNr}: ${key}»`;
    if (DATE_LIKE.test(value)) return value;
    if (KEEP_STRING_KEYS.has(key) && value.length <= 40) return value;
    if (key === "name" && NON_PERSON_CONTEXT.test(parentKey) && value.length <= 40) return value;
    return `«Text ${++textNr}: ${key}»`;
  }
  return value;
}

await Deno.mkdir(FIXTURE_DIR, { recursive: true });
const summary: string[] = [];
for (const [name, r] of Object.entries(results)) {
  await Deno.writeTextFile(`${FIXTURE_DIR}/${name}.json`, JSON.stringify({ status: r.status, body: anon(r.body) }, null, 2) + "\n");
  const data = (r.body as { data?: unknown })?.data;
  summary.push(`${name}: HTTP ${r.status}, ${Array.isArray(data) ? `${data.length} Einträge` : data ? "Objekt" : "–"}`);
}
console.log(`Kinder im Konto: ${students.length}`);
console.log(summary.join("\n"));
console.log(`\nRohdaten (nur lokal): ${RAW_DIR}\nFixtures (anonymisiert): ${FIXTURE_DIR}`);
