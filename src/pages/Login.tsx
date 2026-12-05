import { useState, type FormEvent } from "react";
import { supabase } from "../lib/supabase";
import { APP_NAME } from "../lib/wording";

export default function Login() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
    setBusy(false);
    if (error) {
      setError(
        error.message.toLowerCase().includes("invalid")
          ? "E-Mail oder Passwort stimmen nicht."
          : "Anmelden hat nicht geklappt. Prüf dein Internet und versuch es noch einmal.",
      );
    }
  }

  return (
    <main className="wrap">
      <div className="topbar"><h1 className="app-title"><img src={`${import.meta.env.BASE_URL}icon.svg`} alt="" width={36} height={36} />{APP_NAME}</h1></div>
      <form className="page" onSubmit={submit}>
        <h2>Anmelden</h2>
        <label htmlFor="email">E-Mail</label>
        <input id="email" type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} required />
        <label htmlFor="pw">Passwort</label>
        <input id="pw" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required />
        {error && <p className="error" role="alert">{error}</p>}
        <p><button type="submit" className="block" disabled={busy}>{busy ? "Einen Moment …" : "Anmelden"}</button></p>
        <p className="muted small">Passwort vergessen? Deine Eltern können es im Elternbereich neu setzen.</p>
        <p className="muted small">
          Private Familien-App. Erklärungen, Aufgaben und Korrekturen kommen von einer KI (Claude von Anthropic), nicht von einem Menschen.
          Die KI kann sich irren. Deine Eltern sehen alles, was du hier eingibst und hochlädst. Konten legen nur die Eltern an.
        </p>
      </form>
    </main>
  );
}
