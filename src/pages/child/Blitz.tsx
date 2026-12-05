// Blitzrunde (SPEC-belohnungen 5): 60 Sekunden, 5 Fragen aus den eigenen alten Aufgaben.
// Sofortiges Feedback grün/rot, am Ende Ergebnis und persönlicher Rekord. Kein Vergleich mit anderen.
import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../../lib/api";
import type { Stars } from "../../lib/progress";
import { Confetti } from "../../components/Confetti";
import { auraPlus } from "../../lib/wording";

interface Q { question: string; options: string[]; correct: number }
interface Start { run_id: string; seconds: number; questions: Q[] }
interface Finish { correct: number; total: number; best_before: number | null; new_record: boolean; stars?: Stars & { credited?: { blitz?: number } } }

export default function Blitz() {
  const [start, setStart] = useState<Start | null>(null);
  const [error, setError] = useState("");
  const [running, setRunning] = useState(false);
  const [left, setLeft] = useState(60);
  const [idx, setIdx] = useState(0);
  const [answers, setAnswers] = useState<(number | null)[]>([]);
  const [picked, setPicked] = useState<number | null>(null);
  const [result, setResult] = useState<Finish | null>(null);
  const finishing = useRef(false);

  useEffect(() => {
    api<Start>("blitz_start", {}).then((s) => {
      setStart(s);
      setLeft(s.seconds);
      setAnswers(s.questions.map(() => null));
    }).catch((e) => setError((e as Error).message));
  }, []);

  async function finish(final: (number | null)[]) {
    if (finishing.current || !start) return;
    finishing.current = true;
    setRunning(false);
    try {
      setResult(await api<Finish>("blitz_finish", { run_id: start.run_id, answers: final }));
    } catch (e) {
      setError((e as Error).message);
    }
  }

  // Zeit läuft nur, solange gespielt wird
  useEffect(() => {
    if (!running) return;
    if (left <= 0) {
      finish(answers);
      return;
    }
    const t = setTimeout(() => setLeft((n) => n - 1), 1000);
    return () => clearTimeout(t);
  }, [running, left]); // eslint-disable-line react-hooks/exhaustive-deps

  function choose(i: number) {
    if (!start || picked !== null || !running) return;
    setPicked(i);
    const next = [...answers];
    next[idx] = i;
    setAnswers(next);
    setTimeout(() => {
      setPicked(null);
      if (idx + 1 >= start.questions.length) finish(next);
      else setIdx(idx + 1);
    }, 700);
  }

  const q = start?.questions[idx];
  return (
    <main className="wrap">
      <div className="topbar">
        <h1>⚡ Blitzrunde</h1>
        <Link to="/">Zur Startseite</Link>
      </div>
      {error && <p className="error" role="alert">{error}</p>}

      {!start && !error && <section className="card"><p>Fragen aus deinen alten Aufgaben werden vorbereitet …</p></section>}

      {start && !running && !result && (
        <section className="card">
          <p><strong>60 Sekunden, {start.questions.length} Fragen.</strong></p>
          <p className="muted">Fragen aus deinen alten Aufgaben – vor allem aus denen, bei denen du dich beim ersten Mal vertan hast. So festigst du sie.</p>
          <button className="block" onClick={() => setRunning(true)}>Los!</button>
        </section>
      )}

      {start && running && q && (
        <section className="card blitz">
          <div className="row" style={{ justifyContent: "space-between" }}>
            <span className="small muted">Frage {idx + 1} von {start.questions.length}</span>
            <span className={left <= 10 ? "blitz-time low" : "blitz-time"} aria-live="polite">{left} s</span>
          </div>
          <div className="meter" aria-hidden="true"><span style={{ width: `${(left / start.seconds) * 100}%` }} /></div>
          <p className="blitz-q">{q.question}</p>
          <div className="blitz-options">
            {q.options.map((o, i) => {
              const state = picked === null ? "" : i === q.correct ? " right" : i === picked ? " wrong" : "";
              return (
                <button key={i} type="button" className={`blitz-option${state}`} disabled={picked !== null} onClick={() => choose(i)}>{o}</button>
              );
            })}
          </div>
        </section>
      )}

      {result && (
        <section className="card celebrate">
          {result.new_record && result.correct > 0 && <Confetti />}
          <h2>{result.correct} von {result.total} richtig</h2>
          <p>
            {result.best_before === null
              ? `Dein erster Rekord: ${result.correct} von ${result.total}!`
              : result.new_record
                ? `Neuer Rekord: ${result.correct} von ${result.total}! 🏆`
                : `Dein Rekord steht bei ${result.best_before} von ${result.total}. Weiter so!`}
          </p>
          {result.stars?.credited?.blitz ? <p className="earned"><span className="marker">{auraPlus(result.stars.credited.blitz)}</span></p> : null}
          <Link className="button block" to="/">Zur Startseite</Link>
        </section>
      )}
    </main>
  );
}
