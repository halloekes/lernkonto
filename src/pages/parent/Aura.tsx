// Elternbereich „Aura“ (docs/DECISIONS.md 112 f.): alle Aura-Regeln an einer Stelle mit Erklärung und Beispiel,
// Aura von Hand nachtragen, letzte Nachträge. Regeln ändern nur Eltern, die mindestens ein Kind verwalten
// (set_aura_rules), nachtragen nur für Kinder, die man verwaltet (Edge Function aura_manual).
import { useEffect, useState, type FormEvent } from "react";
import { supabase } from "../../lib/supabase";
import { api } from "../../lib/api";
import type { Child } from "./Parent";
import { ManualList } from "../../components/ManualList";
import {
  AURA, AURA_RULES_INTRO, AURA_RULES_NOTE, AURA_RULES_READONLY, AURA_RULES_TITLE, BLITZ_QUESTIONS, MANUAL_INTRO,
  MANUAL_LEARN, MANUAL_SUBMIT, MANUAL_TITLE, auraRulesPreview, manualSaved, type AuraRules,
  EXTRA_ROUND_RULE,
} from "../../lib/wording";

type Key = keyof AuraRules;
interface Line { key: Key; label: string; help: string; example: (r: AuraRules) => string; min: number; max: number; optional?: boolean }

const LINES: Line[] = [
  { key: "stars_per_unit", label: `${AURA} pro Lerntag (Einheit)`, min: 0, max: 1000,
    help: "Für die erste abgeschlossene Einheit am Tag – egal, wie viele Aufgaben richtig waren.",
    example: (r) => `Einheit am Montag geschafft: +${r.stars_per_unit} ${AURA}. Eine zweite Einheit am selben Tag bringt keine weitere.` },
  { key: "stars_other", label: `${AURA} für „anders gelernt“`, min: 0, max: 1000, optional: true,
    help: "Wenn das Kind „Ich hab heute anders gelernt“ einträgt (Nachhilfe, mit Eltern, für eine Arbeit). Leer = wie ein Lerntag mit Einheit.",
    example: (r) => `Nachhilfe am Dienstag eingetragen: +${r.stars_other ?? r.stars_per_unit} ${AURA}.` },
  { key: "stars_exam_bonus", label: "Bonus fürs Üben auf eine Arbeit", min: 0, max: 1000,
    help: "Zusätzlich zum Lerntag, wenn die Einheit im Prüfungsmodus vor einer Klassenarbeit war (einmal pro Tag).",
    example: (r) => `Einheit „Dafür üben“ zwei Tage vor der Arbeit: +${r.stars_per_unit} + ${r.stars_exam_bonus} = ${r.stars_per_unit + r.stars_exam_bonus} ${AURA}.` },
  { key: "week_goal_days", label: "Wochenziel: Lerntage pro Woche", min: 1, max: 7,
    help: "So viele Lerntage (Mo–So, Einheit oder „anders gelernt“) braucht es fürs Wochenziel.",
    example: (r) => `Bei ${r.week_goal_days} Lerntagen ist das Wochenziel geschafft.` },
  { key: "stars_week_goal", label: `${AURA} fürs erreichte Wochenziel`, min: 0, max: 1000,
    help: "Einmal pro Woche, sobald das Wochenziel erreicht ist.",
    example: (r) => `${r.week_goal_days}. Lerntag der Woche: zusätzlich +${r.stars_week_goal} ${AURA}.` },
  { key: "stars_blitz_per_correct", label: `Blitzrunde: ${AURA} pro richtiger Antwort`, min: 0, max: 100,
    help: `Blitzrunde mit ${BLITZ_QUESTIONS} Fragen aus alten Aufgaben, höchstens einmal pro Tag gutgeschrieben.`,
    example: (r) => `4 von ${BLITZ_QUESTIONS} richtig: +${4 * r.stars_blitz_per_correct} ${AURA}.` },
  { key: "stars_extra_round", label: EXTRA_ROUND_RULE, min: 0, max: 100,
    help: "Nach der letzten Aufgabe kann das Kind freiwillig bis zu 3 Extra-Schwünge mit ähnlichen Aufgaben machen. Die Aura gibt es erst, wenn alle Aufgaben des Schwungs bearbeitet sind.",
    example: (r) => `Zwei Extra-Schwünge fertig gemacht: +${2 * r.stars_extra_round} ${AURA}.` },
];

export default function Aura({ children }: { children: Child[] }) {
  const [reload, setReload] = useState(0);
  return (
    <>
      <AuraRulesForm children={children} />
      <ManualForm children={children} onSaved={() => setReload((n) => n + 1)} />
      <div className="page"><ManualList children={children} reload={reload} limit={30} /></div>
    </>
  );
}

function AuraRulesForm({ children }: { children: Child[] }) {
  const [rules, setRules] = useState<AuraRules | null>(null);
  const [form, setForm] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState("");
  const [error, setError] = useState("");
  const canEdit = children.some((c) => c.manages);

  useEffect(() => {
    supabase.from("family_settings")
      .select("stars_per_unit, stars_other, stars_exam_bonus, stars_week_goal, stars_blitz_per_correct, week_goal_days, stars_extra_round")
      .maybeSingle().then(({ data }) => {
        if (!data) return;
        const r = data as AuraRules;
        setRules(r);
        setForm(Object.fromEntries(LINES.map((l) => [l.key, r[l.key] === null ? "" : String(r[l.key])])));
      });
  }, []);

  // Vorschau aus den aktuell eingetippten Werten (ungültige Felder: gespeicherter Wert)
  const draft: AuraRules | null = rules && (Object.fromEntries(LINES.map((l) => {
    const raw = (form[l.key] ?? "").trim();
    if (l.optional && raw === "") return [l.key, null];
    const n = Number(raw);
    return [l.key, Number.isInteger(n) && n >= l.min && n <= l.max ? n : rules[l.key]];
  })) as unknown as AuraRules);

  async function save(e: FormEvent) {
    e.preventDefault();
    setMsg("");
    setError("");
    const values: Record<string, number | null> = {};
    for (const l of LINES) {
      const raw = (form[l.key] ?? "").trim();
      if (l.optional && raw === "") { values[l.key] = null; continue; }
      const n = Number(raw);
      if (!Number.isInteger(n) || n < l.min || n > l.max) return setError(`„${l.label}“: ganze Zahl von ${l.min} bis ${l.max}.`);
      values[l.key] = n;
    }
    const { error } = await supabase.rpc("set_aura_rules", {
      p_per_unit: values.stars_per_unit, p_other: values.stars_other, p_exam_bonus: values.stars_exam_bonus,
      p_week_goal: values.stars_week_goal, p_blitz: values.stars_blitz_per_correct, p_week_days: values.week_goal_days,
      p_extra_round: values.stars_extra_round,
    });
    if (error) return setError("Speichern hat nicht geklappt.");
    setRules(values as unknown as AuraRules);
    setMsg("Gespeichert – gilt ab sofort.");
  }

  if (!rules || !draft) return <p className="muted">Lädt …</p>;
  return (
    <form className="page aura-rules" onSubmit={save} aria-label={AURA_RULES_TITLE} data-testid="aura-rules">
      <h2>{AURA_RULES_TITLE}</h2>
      <p className="notice" data-testid="aura-preview">{auraRulesPreview(draft)}</p>
      <p className="muted small">{AURA_RULES_INTRO}</p>
      {!canEdit && <p className="muted small">{AURA_RULES_READONLY}</p>}
      {LINES.map((l) => (
        <div key={l.key} className="aura-rule">
          <label htmlFor={l.key}>{l.label}</label>
          <input id={l.key} type="text" inputMode="numeric" value={form[l.key] ?? ""} disabled={!canEdit}
            placeholder={l.optional ? `wie Lerntag (${draft.stars_per_unit})` : undefined}
            onChange={(e) => setForm({ ...form, [l.key]: e.target.value })} />
          <p className="small muted" style={{ margin: "2px 0 0" }}>{l.help}</p>
          <p className="small" style={{ margin: "2px 0 0" }}><em>Beispiel:</em> {l.example(draft)}</p>
        </div>
      ))}
      <p className="small muted">{AURA_RULES_NOTE} Von Hand nachgetragene {AURA} (unten) bestimmt ihr selbst.</p>
      {error && <p className="error" role="alert">{error}</p>}
      {msg && <p className="success" role="status">{msg}</p>}
      {canEdit && <p><button type="submit">Aura-Regeln speichern</button></p>}
    </form>
  );
}

function berlinToday(): string {
  return new Date().toLocaleDateString("en-CA", { timeZone: "Europe/Berlin" });
}

function ManualForm({ children, onSaved }: { children: Child[]; onSaved: () => void }) {
  const mine = children.filter((c) => c.manages && c.options.stars_enabled);
  const [childId, setChildId] = useState("");
  const [date, setDate] = useState(berlinToday());
  const [stars, setStars] = useState("");
  const [reason, setReason] = useState("");
  const [learn, setLearn] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [error, setError] = useState("");
  useEffect(() => {
    if (!childId && mine.length === 1) setChildId(mine[0].id);
  }, [mine, childId]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setMsg("");
    setError("");
    if (!childId) return setError("Bitte wähl ein Kind.");
    setBusy(true);
    try {
      const r = await api<{ ok: boolean; learn: "no" | "added" | "already" }>("aura_manual", {
        child_id: childId, date, stars: Number(stars), reason, learn,
      });
      setMsg(manualSaved(Number(stars), r.learn));
      setStars("");
      setReason("");
      setLearn(false);
      onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="page" onSubmit={submit} aria-label={MANUAL_TITLE} data-testid="manual-form">
      <h2>{MANUAL_TITLE}</h2>
      <p className="muted small">{MANUAL_INTRO}</p>
      {mine.length === 0 ? (
        <p className="muted small">Du verwaltest kein Kind mit {AURA} Farming – nachtragen geht hier nicht.</p>
      ) : (
        <>
          <label htmlFor="manual-child">Kind</label>
          <select id="manual-child" value={childId} onChange={(e) => setChildId(e.target.value)} required>
            <option value="">Bitte wählen …</option>
            {mine.map((c) => <option key={c.id} value={c.id}>{c.display_name}</option>)}
          </select>
          <label htmlFor="manual-date">Datum <span className="hint-label">(heute oder früher)</span></label>
          <input id="manual-date" type="date" value={date} max={berlinToday()} onChange={(e) => setDate(e.target.value)} required />
          <label htmlFor="manual-stars">{AURA} <span className="hint-label">(1 bis 500)</span></label>
          <input id="manual-stars" type="text" inputMode="numeric" value={stars} onChange={(e) => setStars(e.target.value)} required />
          <label htmlFor="manual-reason">Grund <span className="hint-label">(kurz, das Kind sieht ihn)</span></label>
          <input id="manual-reason" type="text" maxLength={200} value={reason} placeholder="z. B. Nachhilfe Mathe" onChange={(e) => setReason(e.target.value)} required />
          <label className="row" style={{ fontWeight: 400, marginTop: 8 }}>
            <input type="checkbox" data-testid="manual-learn" checked={learn} onChange={(e) => setLearn(e.target.checked)} />
            {MANUAL_LEARN}
          </label>
          {error && <p className="error" role="alert">{error}</p>}
          {msg && <p className="success" role="status">{msg}</p>}
          <p><button type="submit" disabled={busy}>{busy ? "Speichert …" : MANUAL_SUBMIT}</button></p>
        </>
      )}
    </form>
  );
}
