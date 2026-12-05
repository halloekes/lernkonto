// Ersteinrichtung: Familie und erstes Elternkonto, geschützt durch einen Einmal-Code.
import { useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { api, ApiError } from "../lib/api";
import { supabase } from "../lib/supabase";
import { APP_NAME } from "../lib/wording";

export default function Setup() {
  const [form, setForm] = useState({ setup_code: "", family_name: "", display_name: "", email: "", password: "" });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof form) => (e: { target: { value: string } }) => setForm({ ...form, [k]: e.target.value });

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      await api("family_admin", { action: "bootstrap", ...form });
      const { error } = await supabase.auth.signInWithPassword({ email: form.email.trim(), password: form.password });
      if (error) throw new ApiError(0, "Konto angelegt, aber die Anmeldung hat nicht geklappt. Bitte melde dich normal an.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Da ist etwas schiefgelaufen.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="wrap">
      <div className="topbar"><h1>{APP_NAME} einrichten</h1></div>
      <form className="page" onSubmit={submit}>
        <h2>Familie und Elternkonto anlegen</h2>
        <p className="muted small">Das geht nur einmal und nur mit dem Einrichtungscode.</p>
        <label htmlFor="code">Einrichtungscode</label>
        <input id="code" type="text" autoComplete="off" value={form.setup_code} onChange={set("setup_code")} required />
        <label htmlFor="fam">Name der Familie</label>
        <input id="fam" type="text" value={form.family_name} onChange={set("family_name")} required />
        <label htmlFor="name">Dein Name</label>
        <input id="name" type="text" value={form.display_name} onChange={set("display_name")} required />
        <label htmlFor="mail">Deine E-Mail</label>
        <input id="mail" type="email" autoComplete="username" value={form.email} onChange={set("email")} required />
        <label htmlFor="pw">Passwort (mindestens 8 Zeichen)</label>
        <input id="pw" type="password" autoComplete="new-password" minLength={8} value={form.password} onChange={set("password")} required />
        {error && <p className="error" role="alert">{error}</p>}
        <p><button type="submit" className="block" disabled={busy}>{busy ? "Einen Moment …" : "Einrichten"}</button></p>
        <p className="small"><Link to="/">Zurück zur Anmeldung</Link></p>
      </form>
    </main>
  );
}
