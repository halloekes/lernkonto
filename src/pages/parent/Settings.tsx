// Einstellungen: Optionen pro Kind (nur für Kinder, die man verwaltet) und familienweite Werte (nur Hauptkonto).
import { useEffect, useState, type FormEvent } from "react";
import { euro, parseEuro } from "../../lib/format";
import { supabase, type Profile } from "../../lib/supabase";
import type { Child } from "./Parent";

interface S {
  family_id: string;
  cents_per_day: number;
  streak_days: number;
  streak_bonus_cents: number;
  weekly_cap_cents: number;
  exam_lead_days: number;
  photo_required_subjects: string[];
  daily_ai_call_limit: number;
  stars_per_unit: number;
  stars_exam_bonus: number;
  stars_week_goal: number;
  stars_blitz_per_correct: number;
  week_goal_days: number;
}

const STAR_FIELDS = ["stars_per_unit", "stars_exam_bonus", "stars_week_goal", "stars_blitz_per_correct", "week_goal_days"] as const;

export default function Settings({ profile, children, onChanged }: { profile: Profile; children: Child[]; onChanged: () => void }) {
  return (
    <>
      <div className="page">
        <h2>Optionen pro Kind</h2>
        <p className="muted small">Was ausgeschaltet ist, sieht das Kind gar nicht. Einschalten wirkt nur nach vorn, rückwirkend wird nichts gutgeschrieben.</p>
        {children.length === 0 && <p className="muted">Noch keine Kinder angelegt.</p>}
        {children.map((c) => <ChildOptions key={c.id} child={c} onChanged={onChanged} />)}
      </div>
      <FamilySettings profile={profile} />
    </>
  );
}

type Option = "money_enabled" | "stars_enabled";
const OPTION_LABEL: Record<Option, string> = {
  money_enabled: "Taschengeld anzeigen und verbuchen",
  stars_enabled: "Sterne und Wunschliste",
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

  useEffect(() => {
    supabase.from("family_settings").select("*").maybeSingle().then(({ data }) => {
      if (!data) return;
      const d = data as S;
      setS(d);
      setForm({
        cents_per_day: euro(d.cents_per_day).replace(" €", ""),
        streak_bonus_cents: euro(d.streak_bonus_cents).replace(" €", ""),
        weekly_cap_cents: euro(d.weekly_cap_cents).replace(" €", ""),
        streak_days: String(d.streak_days),
        exam_lead_days: String(d.exam_lead_days),
        daily_ai_call_limit: String(d.daily_ai_call_limit),
        photo_required_subjects: d.photo_required_subjects.join(", "),
        ...Object.fromEntries(STAR_FIELDS.map((k) => [k, String(d[k])])),
      });
    });
  }, []);

  async function save(e: FormEvent) {
    e.preventDefault();
    setMsg("");
    setError("");
    if (!s) return;
    const money = ["cents_per_day", "streak_bonus_cents", "weekly_cap_cents"].map((k) => parseEuro(form[k].replace(/\./g, "")));
    const ints = ["streak_days", "exam_lead_days", "daily_ai_call_limit"].map((k) => Number(form[k]));
    const stars = STAR_FIELDS.map((k) => Number(form[k]));
    if (money.some((v) => v === null) || ints.some((v) => !Number.isInteger(v) || v < 1) || stars.some((v) => !Number.isInteger(v) || v < 0)) {
      return setError("Bitte prüf die Eingaben: Beträge wie 1,00 und ganze Zahlen.");
    }
    if (stars[4] < 1 || stars[4] > 7) return setError("Das Wochenziel liegt zwischen 1 und 7 Lerntagen.");
    const patch = {
      cents_per_day: money[0],
      streak_bonus_cents: money[1],
      weekly_cap_cents: money[2],
      streak_days: ints[0],
      exam_lead_days: ints[1],
      daily_ai_call_limit: ints[2],
      photo_required_subjects: form.photo_required_subjects.split(",").map((x) => x.trim()).filter(Boolean),
      ...Object.fromEntries(STAR_FIELDS.map((k, i) => [k, stars[i]])),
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
      {field("cents_per_day", "Taschengeld pro Lerntag (€)")}
      {field("streak_days", "Serie: Bonus alle … Schultage")}
      {field("streak_bonus_cents", "Serienbonus (€)")}
      {field("weekly_cap_cents", "Höchstens pro Woche (€)", "(Mo–So, Tagesbetrag + Bonus)")}
      {field("week_goal_days", "Wochenziel: Lerntage pro Woche (Mo–So)")}
      {field("stars_per_unit", "Sterne pro Lerntag")}
      {field("stars_exam_bonus", "Zusatzsterne für Üben auf eine Klassenarbeit")}
      {field("stars_week_goal", "Sterne fürs erreichte Wochenziel")}
      {field("stars_blitz_per_correct", "Sterne pro richtiger Antwort in der Blitzrunde", "(höchstens einmal pro Tag)")}
      {field("exam_lead_days", "Prüfungsmodus ab … Tage vor einer Klassenarbeit")}
      {field("photo_required_subjects", "Fächer mit Pflichtfoto vom Rechenweg", "(mit Komma getrennt)")}
      {field("daily_ai_call_limit", "KI-Anfragen pro Kind und Tag")}
      {error && <p className="error" role="alert">{error}</p>}
      {msg && <p className="success" role="status">{msg}</p>}
      {owner && <p><button type="submit">Speichern</button></p>}
    </form>
  );
}
