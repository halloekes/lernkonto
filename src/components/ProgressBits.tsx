// Anzeige der Spielelemente: Wochenleiste, Weg zum Bonus, Stufe, Sticker.
import { euro } from "../lib/format";
import type { Progress } from "../lib/progress";

const DAY_ICON: Record<string, string> = { done: "✓", missed: "·", free: "–", open: "?", future: "" };
const DAY_TEXT: Record<string, string> = {
  done: "geschafft", missed: "nicht gelernt", free: "schulfrei", open: "heute noch offen", future: "kommt noch",
};

export function WeekStrip({ week }: { week: Progress["week"] }) {
  return (
    <ol className="week" aria-label="Deine Woche">
      {week.map((d) => (
        <li key={d.date} className={`day ${d.state}`} aria-label={`${d.label}: ${DAY_TEXT[d.state]}`}>
          <span className="day-dot" aria-hidden="true">{DAY_ICON[d.state]}</span>
          <span className="day-label" aria-hidden="true">{d.label}</span>
        </li>
      ))}
    </ol>
  );
}

export function BonusPath({ bonus, cents, doneToday }: { bonus: NonNullable<Progress["bonus"]>; cents: number; doneToday: boolean }) {
  const full = bonus.filled === bonus.of;
  const text = full && doneToday
    ? `Serienbonus geholt: +${euro(cents)} 🎁`
    : bonus.days_left === 1
      ? `Noch 1 Lerntag bis zum Bonus (+${euro(cents)}) 🎁`
      : `Noch ${bonus.days_left} Lerntage bis zum Bonus (+${euro(cents)})`;
  return (
    <div className="bonus">
      <div className="bonus-dots" aria-hidden="true">
        {Array.from({ length: bonus.of }, (_, i) => (
          <span key={i} className={i < bonus.filled ? "on" : ""}>{i === bonus.of - 1 ? "🎁" : ""}</span>
        ))}
      </div>
      <p className="small muted" style={{ margin: "4px 0 0" }}>{text}</p>
    </div>
  );
}

export function LevelBar({ level }: { level: Progress["level"] }) {
  const pct = Math.round(level.progress * 100);
  return (
    <div className="level">
      <div className="row" style={{ justifyContent: "space-between" }}>
        <strong><span aria-hidden="true">{level.emoji}</span> Stufe {level.level}: {level.name}</strong>
        {level.next_at !== null && <span className="small muted">{level.units} von {level.next_at}</span>}
      </div>
      <div className="meter" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct}
        aria-label={level.next_name ? `Fortschritt bis ${level.next_name}` : "Höchste Stufe erreicht"}>
        <span style={{ width: `${pct}%` }} />
      </div>
      <p className="small muted" style={{ margin: "4px 0 0" }}>
        {level.next_name ? `Jede geschaffte Einheit bringt dich näher zu: ${level.next_name}` : "Höchste Stufe – du bist eine Rakete! 🚀"}
      </p>
    </div>
  );
}

export function StickerShelf({ stickers, fresh = [] }: { stickers: Progress["stickers"]; fresh?: string[] }) {
  const earned = stickers.filter((s) => s.earned);
  // nächstes Ziel: der unverdiente Sticker, dem am wenigsten fehlt
  const next = stickers.filter((s) => !s.earned).sort((a, b) => (a.need - a.have) / a.need - (b.need - b.have) / b.need)[0];
  return (
    <div>
      <ul className="stickers" aria-label="Deine Sticker">
        {earned.map((s) => (
          <li key={s.id} className={fresh.includes(s.id) ? "sticker fresh" : "sticker"} title={`${s.title}: ${s.text}`}>
            <span className="sticker-emoji" aria-hidden="true">{s.emoji}</span>
            <span className="sticker-title">{s.title}</span>
          </li>
        ))}
        {!earned.length && <li className="muted small">Noch keine Sticker – deine erste Einheit bringt dir den ersten!</li>}
      </ul>
      {next && (
        <p className="small muted" style={{ margin: "6px 0 0" }}>
          Nächster Sticker: <span aria-hidden="true">{next.emoji}</span> <strong>{next.title}</strong> – {next.text} ({next.have}/{next.need})
        </p>
      )}
    </div>
  );
}
