// Schulzugang beste.schule (SPEC 5.4/6.1): Token eintragen, Kinder zuordnen, Abgleich-Status, „Jetzt abgleichen“.
// Der Token steht nur im Eingabefeld und in der einen Anfrage an den Server; danach wird das Feld geleert.
// Er wird nirgends im Browser gespeichert und nie wieder angezeigt.
import { useEffect, useState, type FormEvent } from "react";
import { api } from "../../lib/api";
import { supabase } from "../../lib/supabase";
import type { Child } from "./Parent";

interface Link {
  child_id: string;
  status: string;
  class_label: string | null;
  last_sync_at: string | null;
  last_error: string | null;
}
interface Student {
  id: string;
  forename: string;
  class_label: string | null;
  suggested_child_id: string | null;
}

const STATUS: Record<string, string> = { new: "wird eingerichtet", ok: "verbunden", error: "Fehler", disabled: "abgeschaltet" };

function when(ts: string | null): string {
  if (!ts) return "noch nie";
  return new Date(ts).toLocaleString("de-DE", { timeZone: "Europe/Berlin", dateStyle: "short", timeStyle: "short" });
}

export default function SchoolAccess({ children }: { children: Child[] }) {
  const [links, setLinks] = useState<Link[]>([]);
  const [reload, setReload] = useState(0);
  const [token, setToken] = useState("");
  const [students, setStudents] = useState<Student[] | null>(null);
  const [mapping, setMapping] = useState<Record<string, string>>({}); // student_id → child_id
  const [busy, setBusy] = useState("");
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");
  const [open, setOpen] = useState(false);

  useEffect(() => {
    supabase.from("school_links").select("child_id, status, class_label, last_sync_at, last_error").eq("provider", "beste_schule")
      .then(({ data }) => setLinks((data ?? []) as Link[]));
  }, [reload]);

  async function preview(e: FormEvent) {
    e.preventDefault();
    setErr("");
    setMsg("");
    setBusy("Zugang wird geprüft …");
    try {
      const r = await api<{ students: Student[] }>("school_admin", { action: "preview", token: token.trim() });
      setStudents(r.students);
      setMapping(Object.fromEntries(r.students.filter((s) => s.suggested_child_id).map((s) => [s.id, s.suggested_child_id!])));
    } catch (x) {
      setErr((x as Error).message);
    } finally {
      setBusy("");
    }
  }

  async function save() {
    setErr("");
    const pairs = Object.entries(mapping).filter(([, c]) => c).map(([student_id, child_id]) => ({ student_id, child_id }));
    if (!pairs.length) return setErr("Bitte ordne mindestens ein Kind zu.");
    setBusy("Wird verbunden und abgeglichen …");
    try {
      const r = await api<{ results: { ok: boolean; error?: string }[] }>("school_admin", { action: "link", token: token.trim(), mapping: pairs });
      setToken("");
      setStudents(null);
      setOpen(false);
      const failed = r.results.filter((x) => !x.ok);
      setMsg(failed.length ? `Verbunden, aber der erste Abgleich hat nicht geklappt: ${failed[0].error}` : "Verbunden und abgeglichen.");
      setReload((n) => n + 1);
    } catch (x) {
      setErr((x as Error).message);
    } finally {
      setBusy("");
    }
  }

  async function syncNow() {
    setErr("");
    setMsg("");
    setBusy("Abgleich läuft …");
    try {
      const r = await api<{ results: { ok: boolean; error?: string }[] }>("sync_school", {});
      const failed = r.results.filter((x) => !x.ok);
      setMsg(failed.length ? `Abgleich mit Fehler: ${failed[0].error}` : "Abgleich erledigt.");
      setReload((n) => n + 1);
    } catch (x) {
      setErr((x as Error).message);
    } finally {
      setBusy("");
    }
  }

  const activeLinks = links.filter((l) => l.status !== "disabled");

  return (
    <div className="page">
      <h2>Schulzugang (beste.schule)</h2>
      <p className="muted small">
        Damit sehen die Kinder ihre Fächer des Tages, Ausfälle und anstehende Klassenarbeiten. Noten und Fehlzeiten ruft die App nicht ab.
        Fällt beste.schule aus, wählen die Kinder ihr Fach wie bisher selbst.
      </p>

      {children.map((c) => {
        const l = links.find((x) => x.child_id === c.id);
        return (
          <div key={c.id} className="row" style={{ padding: "6px 0", borderBottom: "1px solid var(--line)" }}>
            <div>
              <strong>{c.display_name}</strong>
              {l ? (
                <div className="small">
                  <span className={l.status === "error" ? "error" : l.status === "ok" ? "success" : "muted"}>{STATUS[l.status] ?? l.status}</span>
                  {l.class_label ? ` · ${l.class_label}` : ""} · letzter Abgleich: {when(l.last_sync_at)}
                  {l.last_error && <div className="error small">{l.last_error}</div>}
                </div>
              ) : (
                <div className="small muted">nicht verbunden</div>
              )}
            </div>
          </div>
        );
      })}

      {activeLinks.length > 0 && (
        <p><button type="button" className="secondary" onClick={syncNow} disabled={!!busy}>Jetzt abgleichen</button></p>
      )}

      {!open && (
        <p>
          <button type="button" onClick={() => setOpen(true)} disabled={!!busy}>
            {activeLinks.length ? "Token erneuern" : "Mit beste.schule verbinden"}
          </button>
        </p>
      )}

      {open && !students && (
        <form onSubmit={preview}>
          <label htmlFor="bs-token">Personal Access Token</label>
          <input id="bs-token" type="password" autoComplete="off" spellCheck={false} value={token} onChange={(e) => setToken(e.target.value)} required minLength={20} />
          <p className="muted small">
            In beste.schule: Benutzerkonto → API → Personal Access Token, nur „Lesezugriff auf die API“. Den Token aus dem Passwort-Manager hier einfügen.
            Er wird verschlüsselt gespeichert und nie wieder angezeigt.
          </p>
          <div className="row">
            <button type="submit" disabled={!!busy || token.trim().length < 20}>Prüfen</button>
            <button type="button" className="link" onClick={() => { setOpen(false); setToken(""); }}>Abbrechen</button>
          </div>
        </form>
      )}

      {open && students && (
        <div>
          <p>In diesem beste.schule-Konto gefunden – bitte zuordnen:</p>
          {students.map((s) => (
            <div key={s.id} className="row" style={{ marginBottom: 8 }}>
              <label htmlFor={`m${s.id}`} style={{ flex: 1, margin: 0 }}>{s.forename}{s.class_label ? ` (${s.class_label})` : ""}</label>
              <select id={`m${s.id}`} value={mapping[s.id] ?? ""} onChange={(e) => setMapping({ ...mapping, [s.id]: e.target.value })}>
                <option value="">nicht verbinden</option>
                {children.map((c) => <option key={c.id} value={c.id}>{c.display_name}</option>)}
              </select>
            </div>
          ))}
          <div className="row">
            <button type="button" onClick={save} disabled={!!busy}>Verbinden</button>
            <button type="button" className="link" onClick={() => { setStudents(null); setOpen(false); setToken(""); }}>Abbrechen</button>
          </div>
        </div>
      )}

      {busy && <p className="muted" aria-live="polite">{busy}</p>}
      {msg && <p className="success" role="status">{msg}</p>}
      {err && <p className="error" role="alert">{err}</p>}
    </div>
  );
}
