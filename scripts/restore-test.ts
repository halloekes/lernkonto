// Test-Wiederherstellung: spielt den JSON-Export in eine leere lokale Supabase-Datenbank
// (Migrationen bereits angewendet) und prüft Zeilenzahlen sowie alle Foto-Prüfsummen.
//
// Aufruf: deno run --allow-net --allow-read --allow-env scripts/restore-test.ts <backup-verzeichnis>
// Env: RESTORE_DB_URL (Standard: lokale Supabase-CLI-Datenbank)
import postgres from "npm:postgres@3.4.7";

const dir = Deno.args[0];
if (!dir) throw new Error("Backup-Verzeichnis fehlt");
const url = Deno.env.get("RESTORE_DB_URL") ?? "postgresql://postgres:postgres@127.0.0.1:54322/postgres";
const dump = JSON.parse(await Deno.readTextFile(`${dir}/db/dump.json`));

// Reihenfolge nach Fremdschlüsseln
const TABLES = [
  "families", "profiles", "child_managers", "child_settings", "family_settings", "school_holidays", "school_links", "lessons",
  "school_events", "school_free_days", "sessions", "session_messages", "session_photos", "session_tasks", "reactions",
  "ledger", "wishes", "wish_redemptions", "wish_proposals", "other_learning", "star_ledger", "blitz_runs", "task_help", "notify_recipients", "notify_optin", "notification_log", "ai_calls", "backup_runs",
];

const sql = postgres(url, { max: 1, onnotice: () => {} });
const problems: string[] = [];
try {
  await sql.begin(async (tx) => {
    await tx`set local session_replication_role = replica`;
    for (const u of dump.auth_users) {
      await tx`
        insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
                                created_at, updated_at, raw_app_meta_data, raw_user_meta_data)
        values ('00000000-0000-0000-0000-000000000000', ${u.id}, 'authenticated', 'authenticated', ${u.email},
                ${u.encrypted_password ?? null}, ${u.email_confirmed_at}, ${u.created_at}, ${u.created_at},
                ${tx.json(u.raw_app_meta_data ?? {})}, ${tx.json(u.raw_user_meta_data ?? {})})
        on conflict (id) do nothing`;
    }
    for (const t of TABLES) {
      const rows = dump[t] ?? [];
      if (!rows.length) continue;
      await tx.unsafe(
        // $1 als Text übergeben, sonst kodiert der Treiber das JSON doppelt
        `insert into public.${t} select * from jsonb_populate_recordset(null::public.${t}, $1::text::jsonb) on conflict do nothing`,
        [JSON.stringify(rows)],
      );
    }
  });

  for (const t of TABLES) {
    const [{ n }] = await sql.unsafe(`select count(*)::int as n from public.${t}`);
    if (n !== dump.counts[t]) problems.push(`${t}: ${n} statt ${dump.counts[t]}`);
  }
  const [{ n: users }] = await sql`select count(*)::int as n from auth.users`;
  if (users !== dump.counts.auth_users) problems.push(`auth.users: ${users} statt ${dump.counts.auth_users}`);

  // Jede Fotozeile muss als Datei mit passender Prüfsumme in der Sicherung liegen
  const photos = await sql`select storage_path, sha256 from public.session_photos`;
  let ok = 0;
  for (const p of photos) {
    try {
      const bytes = await Deno.readFile(`${dir}/photos/${p.storage_path}`);
      const d = await crypto.subtle.digest("SHA-256", bytes);
      const hex = Array.from(new Uint8Array(d)).map((x) => x.toString(16).padStart(2, "0")).join("");
      if (hex === p.sha256) ok++;
      else problems.push("Foto mit falscher Prüfsumme");
    } catch {
      problems.push("Foto fehlt in der Sicherung");
    }
  }
  console.log(JSON.stringify({ tables: TABLES.length, users, photos_checked: photos.length, photos_ok: ok, problems: problems.length }));
} finally {
  await sql.end();
}

if (problems.length) {
  console.error(problems.slice(0, 20).join("\n"));
  Deno.exit(3);
}
console.log("Test-Wiederherstellung erfolgreich.");
