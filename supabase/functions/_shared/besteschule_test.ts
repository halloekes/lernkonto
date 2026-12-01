// Parser-Tests gegen echte, anonymisierte beste.schule-Antworten (fixtures/beste-schule, Abruf 2026-12-01).
import { assert, assertEquals, assertRejects } from "jsr:@std/assert@1";
import { BesteSchuleError, besteSchuleClient, parseJournalDays, parseNoSchoolDates, parseStudents } from "./besteschule.ts";

const fx = async (name: string) =>
  JSON.parse(await Deno.readTextFile(new URL(`./fixtures/beste-schule/${name}.json`, import.meta.url))).body;

Deno.test("beste.schule: zwei Kinder im Konto, je mit Klasse", async () => {
  const s = parseStudents(await fx("students"));
  assertEquals(s.length, 2);
  for (const k of s) {
    assert(/^\d+$/.test(k.id));
    assert(k.forename.length > 0);
    assert(k.class_label !== null);
  }
});

Deno.test("beste.schule: Stunden mit Fach, Stunde und Ausfall (Kind 2 hat 4 Ausfälle)", async () => {
  const d = parseJournalDays(await fx("student2-journal-days"));
  assertEquals(d.lessons.length, 44);
  assertEquals(d.lessons.filter((l) => l.cancelled).length, 4);
  const fr = d.lessons.filter((l) => l.date === "2026-11-25" && l.subject_short === "FR");
  assertEquals(fr.map((l) => [l.period, l.cancelled]), [[5, true], [6, true]]);
  assertEquals(fr[0].subject, "Französisch");
  // sortiert nach Datum und Stunde, keine doppelten Stunden
  const keys = d.lessons.map((l) => `${l.date}#${String(l.period).padStart(2, "0")}`);
  assertEquals(keys, [...new Set(keys)].sort());
});

Deno.test("beste.schule: Klassenarbeiten und Tests, Doppelstunde nur einmal", async () => {
  const d = parseJournalDays(await fx("student2-journal-days"));
  const exams = d.events.filter((e) => e.kind === "exam").map((e) => [e.date, e.subject_short, e.external_id.split(":")[2]]);
  assertEquals(exams, [
    ["2026-12-01", "MA", "KLA"],
    ["2026-12-03", "CH", "LK"],
    ["2026-12-09", "GE", "LK"],
  ]);
  const ma = d.events.find((e) => e.subject_short === "MA")!;
  assertEquals(ma.subject, "Mathematik");
  assert(ma.title && ma.title.length <= 300);
});

Deno.test("beste.schule: Kind 1 – Tests (LK) und Hausaufgaben, Stundenberichte (STU) sind keine Termine", async () => {
  const d = parseJournalDays(await fx("student1-journal-days"));
  const exams = d.events.filter((e) => e.kind === "exam").map((e) => `${e.date} ${e.subject_short}`);
  assertEquals(exams, ["2026-11-25 GE", "2026-11-27 PH", "2026-12-04 FR"]);
  assert(d.events.some((e) => e.kind === "homework"));
  assert(d.events.every((e) => e.kind === "exam" || e.kind === "homework"));
  assertEquals(d.lessons.filter((l) => l.cancelled).length, 0);
});

Deno.test("beste.schule: schulfreie Tage aus dem Stundenplan (Weihnachts- und Winterferien)", async () => {
  const days = parseNoSchoolDates(await fx("student1-time-tables-current"));
  assertEquals(days.length, 64);
  assert(days.includes("2026-12-23"));
  assert(days.includes("2027-02-08"));
  assert(!days.includes("2026-12-01"));
});

Deno.test("beste.schule: kaputte Antworten werfen nicht", () => {
  assertEquals(parseJournalDays(null), { lessons: [], events: [], no_school: [] });
  assertEquals(parseJournalDays({ data: [{ date: "x" }, { date: "2026-12-01", lessons: [{ nr: "a" }, { nr: 1 }] }] }).lessons, []);
  assertEquals(parseStudents({ data: "nope" }), []);
  assertEquals(parseNoSchoolDates({ data: { no_school_dates: ["2026-12-24", 5, "kein datum"] } }), ["2026-12-24"]);
});

Deno.test("beste.schule-Client: Token im Header, 401 → verständlicher Fehler ohne Token", async () => {
  const seen: string[] = [];
  const fake = ((url: string, init?: RequestInit) => {
    seen.push(`${url} ${(init?.headers as Record<string, string>).Authorization}`);
    return Promise.resolve(new Response("{}", { status: 401 }));
  }) as typeof fetch;
  const c = besteSchuleClient("geheimes-token-123", "https://example.test/api", fake);
  const err = await assertRejects(() => c.students(), BesteSchuleError);
  assert(!err.message.includes("geheimes-token-123"));
  assert(seen[0].startsWith("https://example.test/api/students?"));
  assert(seen[0].endsWith("Bearer geheimes-token-123"));
});

Deno.test("beste.schule-Client: blättert durch alle Seiten", async () => {
  const pages: Record<string, unknown> = {
    "1": { data: [{ date: "2026-12-01", lessons: [{ nr: 1, status: "hold", subject: { name: "Mathematik", local_id: "MA" } }] }], meta: { last_page: 2 } },
    "2": { data: [{ date: "2026-12-02", lessons: [{ nr: 1, status: "canceled", subject: { name: "Deutsch", local_id: "DE" } }] }], meta: { last_page: 2 } },
  };
  const fake = ((url: string) => {
    const page = new URL(url).searchParams.get("page")!;
    return Promise.resolve(Response.json(pages[page]));
  }) as typeof fetch;
  const d = await besteSchuleClient("t", "https://example.test/api", fake).days("7", "2026-12-01", "2026-12-02");
  assertEquals(d.lessons.map((l) => [l.date, l.subject_short, l.cancelled]), [["2026-12-01", "MA", false], ["2026-12-02", "DE", true]]);
});

Deno.test("beste.schule: Stunde ohne Fach (echte Antwort, Kind 1 am 26.11., 7. Stunde) wird übersprungen", async () => {
  const body = await fx("student1-journal-days");
  const raw = body.data.flatMap((d: { lessons?: unknown[] }) => d.lessons ?? []).length;
  const d = parseJournalDays(body);
  assertEquals(raw, 48);
  assertEquals(d.lessons.length, 47);
  assert(!d.lessons.some((l) => l.date === "2026-11-26" && l.period === 7));
});

Deno.test("beste.schule: Stundenbericht (STU) wird Thema der Stunde", async () => {
  // echte Abdeckung: Kind 1 hat in 40 von 48 Stunden einen Stundenbericht (eine davon ohne Fach), Kind 2 in 34 von 44
  const d1 = parseJournalDays(await fx("student1-journal-days"));
  const d2 = parseJournalDays(await fx("student2-journal-days"));
  assert(d1.lessons.filter((l) => l.topic).length >= 39);
  assertEquals(d2.lessons.filter((l) => l.topic).length, 34);
  assert(d2.lessons.every((l) => l.topic === null || (l.topic.length > 0 && l.topic.length <= 300)));
  // Stundenberichte sind keine Termine
  assert(d2.events.every((e) => e.kind === "exam" || e.kind === "homework"));
  const own = parseJournalDays({
    data: [{ date: "2026-12-01", lessons: [{ nr: 2, status: "hold", subject: { name: "Mathematik", local_id: "MA" },
      notes: [{ description: "  Brüche   erweitern,\n S. 45 ", type: { local_id: "STU" } }] }] }],
  });
  assertEquals(own.lessons[0].topic, "Brüche erweitern, S. 45");
});
