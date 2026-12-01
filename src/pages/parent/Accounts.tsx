// Kinder (Name, Klasse, Login) und weiteres Elternkonto anlegen, Kinder-Passwort neu setzen.
import { useState, type FormEvent } from "react";
import { api } from "../../lib/api";
import { supabase, type Profile } from "../../lib/supabase";
import type { Child } from "./Parent";
import SchoolAccess from "./SchoolAccess";

export default function Accounts({ profile, children, onChanged }: { profile: Profile; children: Child[]; onChanged: () => void }) {
  return (
    <>
      <div className="page">
        <h2>Kinder</h2>
        {children.length === 0 && <p className="muted">Noch keine Kinder angelegt.</p>}
        {children.map((c) => <ChildRow key={c.id} child={c} onChanged={onChanged} />)}
      </div>
      <SchoolAccess children={children} />
      <NewAccount kind="child" onChanged={onChanged} />
      <NewAccount kind="parent" onChanged={onChanged} />
      <p className="muted small">Angemeldet als {profile.display_name} ({profile.login_email}).</p>
    </>
  );
}

function ChildRow({ child, onChanged }: { child: Child; onChanged: () => void }) {
  const [edit, setEdit] = useState(false);
  const [name, setName] = useState(child.display_name);
  const [nick, setNick] = useState(child.nickname ?? "");
  const [grade, setGrade] = useState(String(child.grade ?? ""));
  const [pw, setPw] = useState("");
  const [msg, setMsg] = useState("");

  async function save(e: FormEvent) {
    e.preventDefault();
    setMsg("");
    const { error } = await supabase.from("profiles").update({ display_name: name.trim(), nickname: nick.trim() || null, grade: Number(grade) }).eq("id", child.id);
    if (error) return setMsg("Speichern hat nicht geklappt.");
    if (pw) {
      try {
        await api("family_admin", { action: "set_password", child_id: child.id, password: pw });
      } catch (err) {
        return setMsg((err as Error).message);
      }
    }
    setPw("");
    setEdit(false);
    onChanged();
  }

  if (!edit) {
    return (
      <div className="row" style={{ padding: "6px 0", borderBottom: "1px solid var(--line)" }}>
        <div>
          <strong>{child.display_name}</strong>{child.nickname && <> („{child.nickname}“)</>} · Klasse {child.grade}
          <div className="small muted">Login: {child.login_email}</div>
        </div>
        <span className="spacer" />
        <button className="secondary" onClick={() => setEdit(true)}>Ändern</button>
      </div>
    );
  }
  return (
    <form onSubmit={save} style={{ borderBottom: "1px solid var(--line)", paddingBottom: 10 }}>
      <label htmlFor={`n${child.id}`}>Name</label>
      <input id={`n${child.id}`} type="text" value={name} onChange={(e) => setName(e.target.value)} required />
      <label htmlFor={`k${child.id}`}>Spitzname <span className="hint-label">(optional – so begrüßt die App {name.trim().split(/\s+/)[0] || "das Kind"})</span></label>
      <input id={`k${child.id}`} type="text" value={nick} onChange={(e) => setNick(e.target.value)} maxLength={30} placeholder="z. B. Kiki" />
      <label htmlFor={`g${child.id}`}>Klasse</label>
      <input id={`g${child.id}`} type="number" min={1} max={13} value={grade} onChange={(e) => setGrade(e.target.value)} required />
      <label htmlFor={`p${child.id}`}>Neues Passwort <span className="hint-label">(leer lassen = unverändert)</span></label>
      <input id={`p${child.id}`} type="text" autoComplete="off" minLength={8} value={pw} onChange={(e) => setPw(e.target.value)} />
      {msg && <p className="error">{msg}</p>}
      <p className="row"><button type="submit">Speichern</button><button type="button" className="secondary" onClick={() => setEdit(false)}>Abbrechen</button></p>
    </form>
  );
}

function NewAccount({ kind, onChanged }: { kind: "child" | "parent"; onChanged: () => void }) {
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ display_name: "", grade: "", email: "", password: "" });
  const [msg, setMsg] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof form) => (e: { target: { value: string } }) => setForm({ ...form, [k]: e.target.value });

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError("");
    setMsg("");
    setBusy(true);
    try {
      await api("family_admin", {
        action: kind === "child" ? "create_child" : "create_parent",
        display_name: form.display_name,
        grade: kind === "child" ? Number(form.grade) : undefined,
        email: form.email,
        password: form.password,
      });
      setMsg(`Angelegt. Login: ${form.email.trim().toLowerCase()} – das Passwort hast du gerade vergeben.`);
      setForm({ display_name: "", grade: "", email: "", password: "" });
      onChanged();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const title = kind === "child" ? "Kind anlegen" : "Zweites Elternkonto anlegen";
  if (!open) return <p><button className="secondary block" onClick={() => setOpen(true)}>{title}</button></p>;

  return (
    <form className="page" onSubmit={submit}>
      <h2>{title}</h2>
      <label htmlFor={`${kind}-name`}>Name</label>
      <input id={`${kind}-name`} type="text" value={form.display_name} onChange={set("display_name")} required maxLength={60} />
      {kind === "child" && (
        <>
          <label htmlFor="child-grade">Klasse</label>
          <input id="child-grade" type="number" min={1} max={13} value={form.grade} onChange={set("grade")} required />
        </>
      )}
      <label htmlFor={`${kind}-mail`}>E-Mail zum Anmelden</label>
      <input id={`${kind}-mail`} type="email" value={form.email} onChange={set("email")} required />
      {kind === "child" && (
        <p className="muted small">Ohne eigene Mail: nimm deine Gmail-Adresse mit Zusatz, z. B. „name+kind@gmail.com“. Es werden keine Mails verschickt.</p>
      )}
      <label htmlFor={`${kind}-pw`}>Passwort (mindestens 8 Zeichen)</label>
      <input id={`${kind}-pw`} type="text" autoComplete="off" minLength={8} value={form.password} onChange={set("password")} required />
      {error && <p className="error" role="alert">{error}</p>}
      {msg && <p className="success" role="status">{msg}</p>}
      <p className="row">
        <button type="submit" disabled={busy}>{busy ? "Einen Moment …" : "Anlegen"}</button>
        <button type="button" className="secondary" onClick={() => setOpen(false)}>Schließen</button>
      </p>
    </form>
  );
}
