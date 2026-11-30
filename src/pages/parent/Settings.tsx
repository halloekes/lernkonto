import { useEffect, useState, type FormEvent } from "react";
import { euro, parseEuro } from "../../lib/format";
import { supabase } from "../../lib/supabase";

interface S {
  family_id: string;
  cents_per_day: number;
  streak_days: number;
  streak_bonus_cents: number;
  weekly_cap_cents: number;
  exam_lead_days: number;
  photo_required_subjects: string[];
  daily_ai_call_limit: number;
}

export default function Settings() {
  const [s, setS] = useState<S | null>(null);
  const [form, setForm] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState("");
  const [error, setError] = useState("");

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
    if (money.some((v) => v === null) || ints.some((v) => !Number.isInteger(v) || v < 1)) {
      return setError("Bitte prüf die Eingaben: Beträge wie 1,00 und ganze Zahlen ab 1.");
    }
    const patch = {
      cents_per_day: money[0],
      streak_bonus_cents: money[1],
      weekly_cap_cents: money[2],
      streak_days: ints[0],
      exam_lead_days: ints[1],
      daily_ai_call_limit: ints[2],
      photo_required_subjects: form.photo_required_subjects.split(",").map((x) => x.trim()).filter(Boolean),
    };
    const { error } = await supabase.from("family_settings").update(patch).eq("family_id", s.family_id);
    if (error) setError("Speichern hat nicht geklappt.");
    else setMsg("Gespeichert.");
  }

  if (!s) return <p className="muted">Lädt …</p>;
  const field = (key: string, label: string, hint?: string) => (
    <>
      <label htmlFor={key}>{label} {hint && <span className="hint-label">{hint}</span>}</label>
      <input id={key} type="text" inputMode="decimal" value={form[key] ?? ""} onChange={(e) => setForm({ ...form, [key]: e.target.value })} />
    </>
  );

  return (
    <form className="page" onSubmit={save}>
      <h2>Einstellungen</h2>
      {field("cents_per_day", "Betrag pro Tag (€)")}
      {field("streak_days", "Serie: Bonus alle … Schultage")}
      {field("streak_bonus_cents", "Serienbonus (€)")}
      {field("weekly_cap_cents", "Höchstens pro Woche (€)", "(Mo–So, Tagesbetrag + Bonus)")}
      {field("exam_lead_days", "Prüfungsmodus ab … Tage vor einer Klassenarbeit", "(ab Phase 2)")}
      {field("photo_required_subjects", "Fächer mit Pflichtfoto vom Rechenweg", "(mit Komma getrennt)")}
      {field("daily_ai_call_limit", "KI-Anfragen pro Kind und Tag")}
      {error && <p className="error" role="alert">{error}</p>}
      {msg && <p className="success" role="status">{msg}</p>}
      <p><button type="submit">Speichern</button></p>
    </form>
  );
}
