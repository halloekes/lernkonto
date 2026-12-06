// Ausführliche Hilfe zu einer Aufgabe (docs/DECISIONS.md 88 ff.): Erklärung, darunter „Jetzt hab ich’s 💡“
// (ähnliche Prüfaufgabe) und „Erklär’s mir bitte nochmal ausführlicher“. Höchstens drei Erklärungen, danach
// freundlich an die Eltern. Die Logik liegt auf dem Server (routes/help.ts); hier nur Anzeige und Knöpfe.
import { AutoTextarea } from "./AutoTextarea";
import { useState } from "react";
import { ReadAloud } from "./ReadAloud";
import {
  HELP_AGAIN, HELP_CHECK_INTRO, HELP_CHECK_LOADING, HELP_GOT_IT, HELP_LOADING, HELP_PARENTS, HELP_PRAISE, HELP_TITLE,
} from "../lib/wording";

export interface Help {
  idx: number;
  topic: string;
  status: "explaining" | "checking" | "understood" | "parents";
  explanations: string[];
  check_question: string | null;
  checks: { question: string; answer: string; correct: boolean }[];
  max: number;
}

export function TaskHelp(props: {
  help: Help | null;
  busy: "" | "explain" | "check" | "answer";
  message: string;
  onAgain: () => void;
  onGotIt: () => void;
  onAnswer: (answer: string) => void;
}) {
  const { help, busy } = props;
  const [answer, setAnswer] = useState("");
  const last = help ? help.explanations.length - 1 : -1;

  function send() {
    if (!answer.trim() || busy) return;
    props.onAnswer(answer.trim());
    setAnswer("");
  }

  return (
    <section className="help-box" aria-label={HELP_TITLE} aria-live="polite" aria-busy={!!busy}>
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
      {props.message && help?.status !== "understood" && help?.status !== "parents" && <p className="hand" role="status">{props.message}</p>}

      {help?.status === "explaining" && (
        busy === "explain" ? <p className="muted">{HELP_LOADING}</p>
          : busy === "check" ? <p className="muted">{HELP_CHECK_LOADING}</p>
          : (
            <div className="help-actions">
              <button type="button" onClick={props.onGotIt}>{HELP_GOT_IT}</button>
              <button type="button" className="secondary" onClick={props.onAgain}>{HELP_AGAIN}</button>
            </div>
          )
      )}

      {help?.status === "checking" && help.check_question && (
        <div className="help-check">
          <p style={{ margin: "8px 0 4px" }}><strong>{HELP_CHECK_INTRO}</strong></p>
          <div className="task-q">{help.check_question}</div>
          <ReadAloud text={help.check_question} label="Aufgabe vorlesen" />
          <label htmlFor={`check-${help.idx}`} className="sr-only">Deine Antwort zur Prüfaufgabe</label>
          <AutoTextarea id={`check-${help.idx}`} value={answer} placeholder="Deine Antwort" maxLength={500} autoComplete="off"
            onChange={(e) => setAnswer(e.target.value)}
            onKeyDown={(e) => {
              // nicht das Aufgaben-Formular abschicken
              if (e.key === "Enter") {
                e.preventDefault();
                send();
              }
            }} />
          <p className="row" style={{ margin: "6px 0 0" }}>
            <button type="button" disabled={!answer.trim() || !!busy} onClick={send}>{busy === "answer" ? "Wird geprüft …" : "Prüfen"}</button>
          </p>
        </div>
      )}

      {help?.status === "understood" && <p className="hand success-text" role="status">{HELP_PRAISE}</p>}
      {help?.status === "parents" && <p className="hand" role="status">{HELP_PARENTS}</p>}
    </section>
  );
}
