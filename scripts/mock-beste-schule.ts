// Ersatz für beste.schule im CI-Integrationstest: liefert die anonymisierten echten Antworten aus
// supabase/functions/_shared/fixtures/beste-schule. Nur lokal, nur für Tests.
// Aufruf: deno run --allow-net --allow-read scripts/mock-beste-schule.ts  (Port 8787)
import { MOCK_TOKEN } from "./mock-beste-schule-token.ts";
const dir = new URL("../supabase/functions/_shared/fixtures/beste-schule/", import.meta.url);
const load = async (n: string) => JSON.parse(await Deno.readTextFile(new URL(`${n}.json`, dir))).body;
const students = await load("students");
const ids: string[] = students.data.map((s: { id: number }) => String(s.id));

Deno.serve({ port: 8787, hostname: "0.0.0.0" }, async (req) => {
  const url = new URL(req.url);
  if (req.headers.get("authorization") !== `Bearer ${MOCK_TOKEN}`) return Response.json({ message: "Unauthenticated." }, { status: 401 });
  const n = ids.indexOf(url.searchParams.get("filter[student]") ?? "") + 1;
  if (url.pathname === "/api/students") return Response.json(students);
  if (url.pathname === "/api/journal/days" && n) return Response.json(await load(`student${n}-journal-days`));
  if (url.pathname === "/api/time-tables/current" && n) return Response.json(await load(`student${n}-time-tables-current`));
  return Response.json({ message: "" }, { status: 404 });
});
