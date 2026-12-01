// Knopf „Vorlesen“ / „Stopp“ für Erklärungen und Aufgaben.
import { useEffect, useState } from "react";
import { speak, speechSupported, stopSpeaking } from "../lib/speech";

export function ReadAloud({ text, label = "Vorlesen" }: { text: string; label?: string }) {
  const [on, setOn] = useState(false);
  useEffect(() => () => stopSpeaking(), []);
  if (!speechSupported() || !text.trim()) return null;
  return (
    <button
      type="button"
      className="secondary small-button"
      aria-pressed={on}
      onClick={() => {
        if (on) {
          stopSpeaking();
          setOn(false);
        } else {
          setOn(true);
          speak(text, () => setOn(false));
        }
      }}
    >
      {on ? "⏹ Stopp" : `🔊 ${label}`}
    </button>
  );
}
