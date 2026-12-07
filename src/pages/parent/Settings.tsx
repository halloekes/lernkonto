// Einstellungen: Optionen pro Kind (nur für Kinder, die man verwaltet) und familienweite Werte (nur Hauptkonto).
import { useEffect, useState, type FormEvent } from "react";
import { supabase, type Profile } from "../../lib/supabase";
import type { Child } from "./Parent";
import { AURA, AURA_SYSTEM } from "../../lib/wording";
import { CONSOLE_USAGE_URL } from "../../lib/aiUsage";
import { MAX_RECIPIENTS, parseEmails } from "../../lib/notify";
import { parsePriceRows, priceRows, type PriceRow, type PriceTable } from "../../lib/aiPrices";

interface S {
  family_id: string;
  exam_lead_days: number;
  photo_required_subjects: string[];
  daily_ai_call_limit: number;
  stars_per_unit: number;
  stars_other: number | null;
  stars_exam_bonus: number;
  stars_week_goal: number;
  stars_blitz_per_correct: number;
  week_goal_days: number;
  team_goal_enabled: boolean;
  team_goal_units: number;
  team_goal_reward: string | null;
}

const STAR_FIELDS = ["stars_per_unit", "stars_exam_bonus", "stars_week_goal", "stars_blitz_per_correct", "week_goal_days"] as const;

export default function Settings({ profile, children, onChanged }: { profile: Profile; children: Child[]; onChanged: () => void }) {
  return (
    <>
      <MyEmails profile={profile} children={children} />
      <div className="page">
        <h2>Optionen pro Kind</h2>
        <p className="muted small">Was ausgeschaltet ist, sieht das Kind gar nicht. Einschalten wirkt nur nach vorn, rückwirkend wird nichts gutgeschrieben.</p>
        {children.length === 0 && <p className="muted">Noch keine Kinder angelegt.</p>}
        {children.map((c) => <ChildOptions key={c.id} child={c} onChanged={onChanged} />)}
      </div>
      <FamilySettings profile={profile} />
      {profile.is_owner === true && <AiCostSettings />}
    </>
  );
}

// Taschengeld gibt es seit dem 5.12.2026 nur noch als Wunsch auf der Wunschliste; der frühere Schalter
// (child_settings.money_enabled) bleibt in der Datenbank, wird aber nicht mehr angezeigt.
type Option = "stars_enabled";
const OPTION_LABEL: Record<Option, string> = {
  stars_enabled: `${AURA_SYSTEM} (${AURA} und Wunschliste)`,
};

function ChildOptions({ child, onChanged }: { child: Child; onChanged: () => void }) {
  const [opts, setOpts] = useState(child.options);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => setOpts(child.options), [child.options]);

  async function toggle(key: Option, next: boolean) {
    setError("");
    setBusy(true);
    setOpts((o) => ({ ...o, [key]: next })); // sofort umschalten, bei Fehler zurück
    const { data, error } = await supabase.from("child_settings").update({ [key]: next }).eq("child_id", child.id).select("child_id");
    setBusy(false);
    if (error || !data?.length) {
      setOpts((o) => ({ ...o, [key]: !next }));
      return setError("Speichern hat nicht geklappt.");
    }
    onChanged();
  }

  return (
    <div style={{ padding: "8px 0", borderBottom: "1px solid var(--line)" }}>
      <strong>{child.display_name}</strong>
      {!child.manages && <span className="muted small"> · wird von einem anderen Elternteil verwaltet</span>}
      {(Object.keys(OPTION_LABEL) as Option[]).map((key) => (
        <label key={key} className="row" style={{ fontWeight: 400, margin: "6px 0 0" }}>
          <input type="checkbox" role="switch" data-option={key} checked={opts[key]} disabled={!child.manages || busy}
            onChange={(e) => toggle(key, e.target.checked)} />
          {OPTION_LABEL[key]}
        </label>
      ))}
      <NotifyRecipients child={child} />
      {error && <p className="error" role="alert">{error}</p>}
    </div>
  );
}

function FamilySettings({ profile }: { profile: Profile }) {
  const [s, setS] = useState<S | null>(null);
  const [form, setForm] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState("");
  const [error, setError] = useState("");
  const owner = profile.is_owner === true;
  const [teamOn, setTeamOn] = useState(false);

  useEffect(() => {
    supabase.from("family_settings").select("*").maybeSingle().then(({ data }) => {
      if (!data) return;
      const d = data as S;
      setS(d);
      setForm({
        exam_lead_days: String(d.exam_lead_days),
        daily_ai_call_limit: String(d.daily_ai_call_limit),
        photo_required_subjects: d.photo_required_subjects.join(", "),
        ...Object.fromEntries(STAR_FIELDS.map((k) => [k, String(d[k])])),
        team_goal_units: String(d.team_goal_units),
        // leer = wie eine Einheit
        stars_other: d.stars_other === null ? "" : String(d.stars_other),
        team_goal_reward: d.team_goal_reward ?? "",
      });
      setTeamOn(d.team_goal_enabled);
    });
  }, []);

  async function save(e: FormEvent) {
    e.preventDefault();
    setMsg("");
    setError("");
    if (!s) return;
    const ints = ["exam_lead_days", "daily_ai_call_limit"].map((k) => Number(form[k]));
    const stars = STAR_FIELDS.map((k) => Number(form[k]));
    if (ints.some((v) => !Number.isInteger(v) || v < 1) || stars.some((v) => !Number.isInteger(v) || v < 0)) {
      return setError("Bitte prüf die Eingaben: nur ganze Zahlen.");
    }
    if (stars[4] < 1 || stars[4] > 7) return setError("Das Wochenziel liegt zwischen 1 und 7 Lerntagen.");
    const otherRaw = (form.stars_other ?? "").trim();
    const starsOther = otherRaw === "" ? null : Number(otherRaw);
    if (starsOther !== null && (!Number.isInteger(starsOther) || starsOther < 0 || starsOther > 1000)) {
      return setError("Bitte prüf die Eingaben: nur ganze Zahlen.");
    }
    const teamUnits = Number(form.team_goal_units);
    if (!Number.isInteger(teamUnits) || teamUnits < 1 || teamUnits > 50) return setError("Das Teamziel liegt zwischen 1 und 50 Einheiten pro Woche.");
    if ((form.team_goal_reward ?? "").trim().length > 80) return setError("Die Teamziel-Belohnung hat höchstens 80 Zeichen.");
    const patch = {
      exam_lead_days: ints[0],
      daily_ai_call_limit: ints[1],
      photo_required_subjects: form.photo_required_subjects.split(",").map((x) => x.trim()).filter(Boolean),
      ...Object.fromEntries(STAR_FIELDS.map((k, i) => [k, stars[i]])),
      stars_other: starsOther,
      team_goal_enabled: teamOn,
      team_goal_units: teamUnits,
      team_goal_reward: (form.team_goal_reward ?? "").trim() || null,
    };
    const { data, error } = await supabase.from("family_settings").update(patch).eq("family_id", s.family_id).select("family_id");
    if (error || !data?.length) setError("Speichern hat nicht geklappt.");
    else setMsg("Gespeichert.");
  }

  if (!s) return <p className="muted">Lädt …</p>;
  const field = (key: string, label: string, hint?: string) => (
    <>
      <label htmlFor={key}>{label} {hint && <span className="hint-label">{hint}</span>}</label>
      <input id={key} type="text" inputMode="decimal" value={form[key] ?? ""} disabled={!owner}
        onChange={(e) => setForm({ ...form, [key]: e.target.value })} />
    </>
  );

  return (
    <form className="page" onSubmit={save}>
      <h2>Für die ganze Familie</h2>
      {!owner && <p className="muted small">Diese Werte kann nur das Hauptkonto der Familie ändern.</p>}
      <h3>{AURA_SYSTEM}</h3>
      {field("week_goal_days", "Wochenziel: Lerntage pro Woche (Mo–So)")}
      {field("stars_per_unit", `${AURA} pro Lerntag`)}
      {field("stars_other", `${AURA} fürs „anders gelernt“ (Nachhilfe u. Ä.)`, "(leer = wie ein Lerntag mit Einheit)")}
      {field("stars_exam_bonus", `Zusätzliche ${AURA} fürs Üben auf eine Klassenarbeit`)}
      {field("stars_week_goal", `${AURA} fürs erreichte Wochenziel`)}
      {field("stars_blitz_per_correct", `${AURA} pro richtiger Antwort in der Blitzrunde`, "(höchstens einmal pro Tag)")}
      <h3>Teamziel</h3>
      <label className="row" style={{ fontWeight: 400 }}>
        <input type="checkbox" role="switch" data-option="team_goal_enabled" checked={teamOn} disabled={!owner} onChange={(e) => setTeamOn(e.target.checked)} />
        Teamziel für alle Kinder
      </label>
      <p className="muted small" style={{ marginTop: 0 }}>Alle Kinder sammeln gemeinsam: jede abgeschlossene Einheit zählt, höchstens eine pro Kind und Tag (Mo–So). Niemand sieht, wer wie viel beigetragen hat.</p>
      {teamOn && (
        <>
          {field("team_goal_units", "Einheiten pro Woche")}
          <label htmlFor="team_goal_reward">Gemeinsame Belohnung <span className="hint-label">(z. B. „Pizzaabend“, höchstens 80 Zeichen)</span></label>
          <input id="team_goal_reward" type="text" maxLength={80} value={form.team_goal_reward ?? ""} disabled={!owner}
            onChange={(e) => setForm({ ...form, team_goal_reward: e.target.value })} />
        </>
      )}
      <h3>Sonstiges</h3>
      {field("exam_lead_days", "Prüfungsmodus ab … Tage vor einer Klassenarbeit")}
      {field("photo_required_subjects", "Fächer mit Pflichtfoto vom Rechenweg", "(mit Komma getrennt)")}
      {field("daily_ai_call_limit", "KI-Anfragen pro Kind und Tag")}
      {error && <p className="error" role="alert">{error}</p>}
      {msg && <p className="success" role="status">{msg}</p>}
      {owner && <p><button type="submit">Speichern</button></p>}
    </form>
  );
}

/** KI-Kosten (nur Hauptkonto): Monatsbudget und Preistabelle für die Verbrauchsschätzung in der Übersicht. */
function AiCostSettings() {
  const [familyId, setFamilyId] = useState("");
  const [table, setTable] = useState<PriceTable | null>(null);
  const [rows, setRows] = useState<PriceRow[]>([]);
  const [budget, setBudget] = useState("");
  const [msg, setMsg] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    supabase.from("family_settings").select("family_id, ai_price_table, monthly_ai_budget_usd").maybeSingle().then(({ data }) => {
      if (!data) return;
      setFamilyId(data.family_id);
      setTable(data.ai_price_table as PriceTable);
      setRows(priceRows(data.ai_price_table as PriceTable));
      setBudget(String(data.monthly_ai_budget_usd).replace(".", ","));
    });
  }, []);

  function setCell(i: number, key: keyof PriceRow, value: string) {
    setRows(rows.map((r, j) => (j === i ? { ...r, [key]: value } : r)));
  }

  async function save(e: FormEvent) {
    e.preventDefault();
    setMsg("");
    setError("");
    if (!table) return;
    const b = Number(budget.replace(",", "."));
    if (!Number.isFinite(b) || b <= 0 || b > 10000) return setError("Das Monatsbudget liegt zwischen 0,01 und 10.000 $.");
    const parsed = parsePriceRows(rows);
    if ("error" in parsed) return setError(parsed.error);
    const today = new Date().toLocaleDateString("en-CA", { timeZone: "Europe/Berlin" });
    const next: PriceTable = { ...table, checked_on: today, models: parsed.models };
    const { data, error } = await supabase.from("family_settings")
      .update({ ai_price_table: next, monthly_ai_budget_usd: Math.round(b * 100) / 100 }).eq("family_id", familyId).select("family_id");
    if (error || !data?.length) return setError("Speichern hat nicht geklappt. Bitte prüf die Preise.");
    setTable(next);
    setMsg("Gespeichert.");
  }

  if (!table) return null;
  return (
    <form className="page" onSubmit={save} aria-label="KI-Kosten">
      <h2>KI-Kosten</h2>
      <p className="muted small">
        Grundlage für die Schätzung „KI-Verbrauch“ in der Übersicht. Verbindlich ist die <a href={CONSOLE_USAGE_URL} target="_blank" rel="noreferrer">Anthropic Console</a>.
        Preise in US-Dollar pro Million Tokens, wie auf der Anthropic-Preisseite. Stand: {table.checked_on.split("-").reverse().join(".")}.
      </p>
      <label htmlFor="monthly_ai_budget_usd">Monatsbudget ($) <span className="hint-label">(ab 80 % erscheint ein Hinweis in der Übersicht)</span></label>
      <input id="monthly_ai_budget_usd" type="text" inputMode="decimal" value={budget} onChange={(e) => setBudget(e.target.value)} />
      <h3>Preise pro Modell</h3>
      <div className="price-table">
        {rows.map((r, i) => (
          <fieldset key={i} className="price-row">
            <legend className="sr-only">Modell {i + 1}</legend>
            <label>Modell<input type="text" value={r.model} onChange={(e) => setCell(i, "model", e.target.value)} placeholder="z. B. claude-sonnet-5-5" /></label>
            <label>Input<input type="text" inputMode="decimal" value={r.input} onChange={(e) => setCell(i, "input", e.target.value)} /></label>
            <label>Output<input type="text" inputMode="decimal" value={r.output} onChange={(e) => setCell(i, "output", e.target.value)} /></label>
            <label>Lange Prompts ab Tokens <span className="hint-label">(optional)</span><input type="text" inputMode="numeric" value={r.long_above} onChange={(e) => setCell(i, "long_above", e.target.value)} /></label>
            <label>Input darüber<input type="text" inputMode="decimal" value={r.long_input} onChange={(e) => setCell(i, "long_input", e.target.value)} /></label>
            <label>Output darüber<input type="text" inputMode="decimal" value={r.long_output} onChange={(e) => setCell(i, "long_output", e.target.value)} /></label>
            <button type="button" className="link" onClick={() => setRows(rows.filter((_, j) => j !== i))}>Zeile entfernen</button>
          </fieldset>
        ))}
      </div>
      <p><button type="button" className="secondary" onClick={() => setRows([...rows, { model: "", input: "", output: "", long_above: "", long_input: "", long_output: "" }])}>Modell hinzufügen</button></p>
      {error && <p className="error" role="alert">{error}</p>}
      {msg && <p className="success" role="status">{msg}</p>}
      <p><button type="submit">KI-Kosten speichern</button></p>
    </form>
  );
}

/** E-Mail an die Eltern, wenn das Kind nach drei Erklärungen an euch weitergegeben wird oder die KI Belastung bemerkt. */
function NotifyRecipients({ child }: { child: Child }) {
  const [value, setValue] = useState("");
  const [saved, setSaved] = useState<string[]>([]);
  const [msg, setMsg] = useState("");
  const [error, setError] = useState("");
  const id = `notify-${child.id}`;

  useEffect(() => {
    supabase.from("notify_recipients").select("emails").eq("child_id", child.id).maybeSingle().then(({ data }) => {
      const list = (data?.emails as string[] | undefined) ?? [];
      setSaved(list);
      setValue(list.join(", "));
    });
  }, [child.id]);

  async function save() {
    setMsg("");
    setError("");
    const { emails, invalid } = parseEmails(value);
    if (invalid.length) return setError(`Das sieht nicht nach einer E-Mail-Adresse aus: ${invalid.join(", ")}`);
    if (emails.length > MAX_RECIPIENTS) return setError(`Höchstens ${MAX_RECIPIENTS} Adressen.`);
    // erst ändern, sonst neu anlegen (kein Upsert: child_id selbst ist nicht änderbar)
    let res = await supabase.from("notify_recipients").update({ emails }).eq("child_id", child.id).select("emails");
    if (!res.error && !res.data?.length) res = await supabase.from("notify_recipients").insert({ child_id: child.id, emails }).select("emails");
    if (res.error || !res.data?.length) return setError("Speichern hat nicht geklappt.");
    setSaved(emails);
    setValue(emails.join(", "));
    setMsg(emails.length ? "Gespeichert." : "Gespeichert – es gehen keine E-Mails raus.");
  }

  return (
    <div style={{ marginTop: 8 }}>
      <label htmlFor={id} style={{ fontWeight: 400 }}>
        Weitere E-Mail-Adressen <span className="hint-label">(für Personen ohne eigenes Elternkonto; mit Komma getrennt, höchstens {MAX_RECIPIENTS})</span>
      </label>
      <div className="row" style={{ gap: 8, alignItems: "stretch" }}>
        <input id={id} type="text" inputMode="email" autoComplete="off" value={value} disabled={!child.manages}
          placeholder="z. B. oma@example.com" onChange={(e) => setValue(e.target.value)} style={{ flex: 1 }} />
        {child.manages && <button type="button" className="secondary" onClick={save} disabled={value.trim() === saved.join(", ")}>Speichern</button>}
      </div>
      <p className="muted small" style={{ margin: "4px 0 0" }}>
        Diese Adressen bekommen die E-Mails zu {child.display_name} zusätzlich zu den Elternkonten, die sie oben unter „Meine E-Mails“ eingeschaltet haben.
      </p>
      {msg && <p className="small success" role="status">{msg}</p>}
      {error && <p className="error" role="alert">{error}</p>}
    </div>
  );
}

/** Jedes Elternkonto entscheidet selbst, ob es die E-Mails zu einem Kind bekommt (an die eigene Login-Adresse). */
function MyEmails({ profile, children }: { profile: Profile; children: Child[] }) {
  const [on, setOn] = useState<Record<string, boolean> | null>(null);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    supabase.from("notify_optin").select("child_id, enabled").eq("parent_id", profile.id).then(({ data }) => {
      setOn(Object.fromEntries((data ?? []).map((r) => [r.child_id as string, r.enabled === true])));
    });
  }, [profile.id]);

  async function toggle(childId: string, next: boolean) {
    setError("");
    setBusy(childId);
    setOn((o) => ({ ...o, [childId]: next }));
    // erst ändern, sonst neu anlegen (kein Upsert: parent_id/child_id sind nicht änderbar)
    let res = await supabase.from("notify_optin").update({ enabled: next }).eq("parent_id", profile.id).eq("child_id", childId).select("child_id");
    if (!res.error && !res.data?.length) res = await supabase.from("notify_optin").insert({ parent_id: profile.id, child_id: childId, enabled: next }).select("child_id");
    setBusy("");
    if (res.error || !res.data?.length) {
      setOn((o) => ({ ...o, [childId]: !next }));
      setError("Speichern hat nicht geklappt.");
    }
  }

  if (!children.length) return null;
  return (
    <div className="page" data-testid="my-emails">
      <h2>Meine E-Mails</h2>
      <p className="muted small">
        Sofort eine E-Mail an <strong>{profile.login_email ?? "deine Login-Adresse"}</strong>, wenn ein Kind nach drei Erklärungen nicht weiterkommt
        („bitte gemeinsam anschauen“, mit Link zur Einheit) oder die KI Anzeichen von Belastung bemerkt. Das stellst du nur für dich ein.
      </p>
      {on === null ? <p className="muted">Lädt …</p> : children.map((c) => (
        <label key={c.id} className="row" style={{ fontWeight: 400, margin: "6px 0 0" }}>
          <input type="checkbox" role="switch" data-optin={c.id} checked={on[c.id] === true} disabled={busy === c.id}
            onChange={(e) => toggle(c.id, e.target.checked)} />
          E-Mails zu {c.display_name}
        </label>
      ))}
      {error && <p className="error" role="alert">{error}</p>}
    </div>
  );
}
