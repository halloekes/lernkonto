// „Mein Look“ (SPEC-belohnungen 7): Farbschema mit Vorschau und Profil-Emoji. Weitere Schemata kommen
// mit den Stufen. Gespeichert wird über die Edge Function, die die Freischaltung prüft.
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../../lib/api";
import { applyTheme, AVATARS, KARO_REFERENCE, THEMES, themeById, type Theme } from "../../lib/themes";

interface TodayLook { look?: { theme: string; avatar: string | null }; progress?: { level: { level: number; name: string } } | null }

function previewVars(t: Theme): Record<string, string> {
  return t.vars ?? KARO_REFERENCE.light;
}

export default function Look() {
  const [level, setLevel] = useState<number | null>(null);
  const [theme, setTheme] = useState("karo");
  const [avatar, setAvatar] = useState<string | null>(null);
  const [saved, setSaved] = useState({ theme: "karo", avatar: null as string | null });
  const [msg, setMsg] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    api<TodayLook>("today").then((t) => {
      setLevel(t.progress?.level.level ?? 1);
      const th = t.look?.theme ?? "karo";
      setTheme(th);
      setAvatar(t.look?.avatar ?? null);
      setSaved({ theme: th, avatar: t.look?.avatar ?? null });
    }).catch((e) => setError((e as Error).message));
    // beim Verlassen ohne Speichern wieder das gespeicherte Schema zeigen
    return () => applyTheme(themeById(document.documentElement.dataset.savedTheme).id);
  }, []);

  function preview(id: string) {
    setTheme(id);
    setMsg("");
    applyTheme(id);
  }

  async function save() {
    setError("");
    setMsg("");
    try {
      await api("set_look", { theme, avatar });
      setSaved({ theme, avatar });
      document.documentElement.dataset.savedTheme = theme;
      setMsg("Gespeichert! So sieht deine App jetzt aus.");
    } catch (e) {
      setError((e as Error).message);
    }
  }

  const changed = theme !== saved.theme || avatar !== saved.avatar;
  return (
    <main className="wrap">
      <div className="topbar">
        <h1>🎨 Mein Look</h1>
        <Link to="/">Zur Startseite</Link>
      </div>
      {error && <p className="error" role="alert">{error}</p>}
      {level === null ? <p className="muted">Lädt …</p> : (
        <>
          <section className="card">
            <h2 style={{ marginTop: 0 }}>Farben</h2>
            <p className="small muted">Neue Farben schaltest du mit deinen Stufen frei. Du bist auf Stufe {level}.</p>
            <div className="theme-grid" role="radiogroup" aria-label="Farbschema">
              {THEMES.map((t) => {
                const v = previewVars(t);
                const locked = level < t.unlock;
                return (
                  <button key={t.id} type="button" role="radio" aria-checked={theme === t.id} disabled={locked}
                    className={theme === t.id ? "theme-card on" : "theme-card"} onClick={() => preview(t.id)}
                    style={{ background: v["--paper"], color: v["--ink"], borderColor: theme === t.id ? v["--accent"] : v["--line"] }}>
                    <span className="theme-sample" style={{ background: v["--page"], borderLeftColor: v["--correct"] }}>
                      <span style={{ background: v["--marker"], color: v["--marker-ink"], padding: "0 4px" }}>Aa</span>{" "}
                      <span style={{ color: v["--correct"], fontFamily: "Caveat, cursive" }}>gut!</span>
                    </span>
                    <strong>{t.name}</strong>
                    <span className="small" style={{ color: v["--muted"] }}>{locked ? `🔒 ab Stufe ${t.unlock}` : theme === t.id ? "ausgewählt" : "frei"}</span>
                  </button>
                );
              })}
            </div>
          </section>
          <section className="card">
            <h2 style={{ marginTop: 0 }}>Dein Symbol</h2>
            <div className="row" role="radiogroup" aria-label="Profil-Emoji" style={{ flexWrap: "wrap", gap: 6 }}>
              <button type="button" role="radio" aria-checked={avatar === null} className={avatar === null ? "emoji-pick on" : "emoji-pick"} onClick={() => setAvatar(null)}>–</button>
              {AVATARS.map((a) => (
                <button key={a} type="button" role="radio" aria-checked={avatar === a} className={avatar === a ? "emoji-pick on" : "emoji-pick"} onClick={() => setAvatar(a)}>{a}</button>
              ))}
            </div>
          </section>
          {msg && <p className="success" role="status">{msg}</p>}
          <button className="block" disabled={!changed} onClick={save}>Speichern</button>
        </>
      )}
    </main>
  );
}
