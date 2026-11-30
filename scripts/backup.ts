// Nächtliche Sicherung (läuft im privaten Repo lernkonto-backup, SPEC 4.1).
// Holt den Datenbank-Export und alle noch nicht gesicherten Fotos und legt sie im Backup-Verzeichnis ab.
// Fotos werden nie gelöscht oder überschrieben; jeder Download wird gegen den gespeicherten SHA-256 geprüft.
//
// Aufruf: deno run --allow-net --allow-read --allow-write --allow-env scripts/backup.ts <backup-verzeichnis>
// Env: LERNKONTO_API (https://<ref>.supabase.co/functions/v1/api), BACKUP_TOKEN

const target = Deno.args[0];
if (!target) throw new Error("Backup-Verzeichnis fehlt");
const API = Deno.env.get("LERNKONTO_API");
const TOKEN = Deno.env.get("BACKUP_TOKEN");
if (!API || !TOKEN) throw new Error("LERNKONTO_API oder BACKUP_TOKEN fehlt");

async function call<T>(body: Record<string, unknown>): Promise<T> {
  const res = await fetch(`${API}/backup_export`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-backup-token": TOKEN! },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`backup_export ${body.action}: HTTP ${res.status}`);
  return await res.json() as T;
}

async function sha256Hex(b: Uint8Array<ArrayBuffer>): Promise<string> {
  const d = await crypto.subtle.digest("SHA-256", b);
  return Array.from(new Uint8Array(d)).map((x) => x.toString(16).padStart(2, "0")).join("");
}

async function exists(p: string): Promise<boolean> {
  try {
    await Deno.stat(p);
    return true;
  } catch {
    return false;
  }
}

interface Dump {
  counts: Record<string, number>;
  storage_objects: { name: string; size: number }[];
  session_photos: { storage_path: string; sha256: string }[];
  [k: string]: unknown;
}

const startedAt = new Date().toISOString();
const dump = await call<Dump>({ action: "dump" });
await Deno.mkdir(`${target}/db`, { recursive: true });
// Eine Datei, täglich überschrieben – die Git-Historie hält jede Version.
await Deno.writeTextFile(`${target}/db/dump.json`, JSON.stringify(dump, null, 1));

const hashes = new Map(dump.session_photos.map((p) => [p.storage_path, p.sha256]));
const missing: string[] = [];
for (const o of dump.storage_objects) {
  if (!(await exists(`${target}/photos/${o.name}`))) missing.push(o.name);
}

let downloaded = 0;
let failed = 0;
for (let i = 0; i < missing.length; i += 100) {
  const batch = missing.slice(i, i + 100);
  const { urls } = await call<{ urls: { path: string; url: string | null; error: string | null }[] }>({ action: "photo_urls", paths: batch });
  for (const u of urls) {
    if (!u.url) {
      failed++;
      continue;
    }
    const res = await fetch(u.url);
    if (!res.ok) {
      failed++;
      await res.body?.cancel();
      continue;
    }
    const bytes = new Uint8Array(await res.arrayBuffer());
    const expected = hashes.get(u.path);
    if (expected && (await sha256Hex(bytes)) !== expected) {
      console.error(`Prüfsumme stimmt nicht: Foto ${downloaded + failed + 1}`);
      failed++;
      continue;
    }
    const file = `${target}/photos/${u.path}`;
    await Deno.mkdir(file.slice(0, file.lastIndexOf("/")), { recursive: true });
    await Deno.writeFile(file, bytes, { createNew: true });
    downloaded++;
  }
}

let photoCount = 0;
let photoBytes = 0;
for (const o of dump.storage_objects) {
  if (await exists(`${target}/photos/${o.name}`)) {
    photoCount++;
    photoBytes += o.size ?? 0;
  }
}
const tableRows = Object.entries(dump.counts)
  .filter(([k]) => k !== "storage_objects")
  .reduce((n, [, v]) => n + v, 0);

const summary = {
  started_at: startedAt,
  table_rows: tableRows,
  photo_count: photoCount,
  photo_bytes: photoBytes,
  photos_new: downloaded,
  photos_failed: failed,
  photos_total: dump.storage_objects.length,
};
await Deno.writeTextFile(`${target}/db/last-run.json`, JSON.stringify(summary, null, 1));
// Nur Zahlen ins Log, keine Inhalte
console.log(JSON.stringify(summary));
if (failed > 0 || photoCount !== dump.storage_objects.length) {
  console.error("Nicht alle Fotos gesichert.");
  Deno.exit(2);
}
