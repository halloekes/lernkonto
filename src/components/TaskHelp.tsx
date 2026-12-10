// Ausführliche Hilfe zu einer Aufgabe, nur auf Wunsch (docs/DECISIONS.md 88 ff., 115 ff.): Erklärung, darunter
// „Jetzt hab ich’s 💡“ (zurück zur selben Aufgabe bzw. weiter, wenn sie schon aufgedeckt ist) und „Erklär’s mir bitte
// nochmal ausführlicher“. Höchstens drei Erklärungen, danach freundlich an die Eltern. Keine Prüfaufgaben mehr.
// Die Logik liegt auf dem Server (routes/help.ts); hier nur Anzeige und Knöpfe.
import { ReadAloud } from "./ReadAloud";
import { HELP_AGAIN, HELP_GOT_IT, HELP_LOADING, HELP_PARENTS, HELP_TITLE } from "../lib/wording";

export interface Help {
  idx: number;
  topic: string;
  status: "explaining" | "checking" | "understood" | "parents";
  explanations: string[];
  max: number;
}

export function TaskHelp(props: {
  help: Help | null;
  busy: boolean;
  message: string;
  onAgain: () => void;
  onGotIt: () => void;
}) {
  const { help, busy } = props;
  const last = help ? help.explanations.length - 1 : -1;
  const open = help?.status === "explaining" || help?.status === "checking";

  return (
    <section className="help-box" aria-label={HELP_TITLE} aria-live="polite" aria-busy={busy} data-testid="task-help">
      <h3>{HELP_TITLE}{help?.topic ? <span className="hint-label"> · {help.topic}</span> : null}</h3>
      {!help && <p className="muted">{HELP_LOADING}</p>}
      {help?.explanations.map((e, i) => i < last ? (
        <details key={i} className="help-old">
          <summary>Erklärung {i + 1}</summary>
          <div className="explanation">{e}</div>
        </details>
      ) : (
        <div key={i}>
          {help.explanations.length > 1 && <p className="small muted" style={{ margin: "8px 0 4px" }}>Erklärung {i + 1} von höchstens {help.max}</p>}
          <div className="explanation">{e}</div>
          <p style={{ margin: "6px 0 10px" }}><ReadAloud text={e} /></p>
        </div>
      ))}
      {props.message && <p className="hand" role="status">{props.message}</p>}

      {open && (
        busy ? <p className="muted">{HELP_LOADING}</p> : (
          <div className="help-actions">
            <button type="button" onClick={props.onGotIt}>{HELP_GOT_IT}</button>
            <button type="button" className="secondary" onClick={props.onAgain}>{HELP_AGAIN}</button>
          </div>
        )
      )}
      {help?.status === "parents" && !props.message && <p className="hand" role="status">{HELP_PARENTS}</p>}
    </section>
  );
}
