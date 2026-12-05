// Balken „Aura-Form“: wie sehr das Kind gerade dranbleibt (0–100 %, berechnet auf dem Server).
// Reine Anzeige: zieht nie Aura ab, nennt keine verpassten Tage und keine entgangene Aura.
import { AURA_FORM, auraFormText } from "../lib/wording";

export function AuraForm({ percent, compact = false }: { percent: number; compact?: boolean }) {
  const p = Math.max(0, Math.min(100, Math.round(percent)));
  const text = auraFormText(p);
  if (compact) return <span>{AURA_FORM}: <strong>{p} %</strong> <span className="muted">({text})</span></span>;
  return (
    <div className="aura-form">
      <div className="row" style={{ justifyContent: "space-between", alignItems: "baseline" }}>
        <span className="aura-title">{AURA_FORM}</span>
        <span><strong>{p} %</strong> · {text}</span>
      </div>
      <div className="meter" role="meter" aria-label={AURA_FORM} aria-valuemin={0} aria-valuemax={100} aria-valuenow={p} aria-valuetext={`${p} %, ${text}`}>
        <span style={{ width: `${p}%` }} />
      </div>
    </div>
  );
}
