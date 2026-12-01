// Vorlesen mit der eingebauten Sprachausgabe des Geräts (Web Speech API, keine Kosten, kein Server).
// Rechenausdrücke werden vorher in Sprache umgeschrieben, weil Stimmen „3/4“ oder „·“ sonst holprig lesen.

const SUPER: Record<string, string> = { "²": " hoch 2", "³": " hoch 3" };

/** Text in gut vorlesbare Form bringen (reine Funktion, getestet). */
export function speakable(text: string): string {
  return text
    .replace(/(\d)\s*\/\s*(\d)/g, "$1 durch $2")
    .replace(/(\d)\s*·\s*(\d)/g, "$1 mal $2")
    .replace(/\s·\s/g, " mal ")
    .replace(/(\d)\s*:\s*(\d)/g, "$1 geteilt durch $2")
    .replace(/(\d)\s*\+\s*(\d)/g, "$1 plus $2")
    .replace(/(\d)\s*[−-]\s*(\d)/g, "$1 minus $2")
    .replace(/\s=\s/g, " gleich ")
    .replace(/[²³]/g, (m) => SUPER[m])
    .replace(/√\s*/g, "Wurzel aus ")
    .replace(/^\s*[–-]\s+/gm, "")
    .replace(/<\/?kind>/g, "")
    .replace(/\[\[SORGE\]\]/g, "")
    .replace(/[ \t]+/g, " ")
    .trim();
}

/** In Sätze/Absätze teilen – iOS bricht sehr lange Äußerungen sonst ab. */
export function chunks(text: string, max = 220): string[] {
  const parts = text.split(/(?<=[.!?])\s+|\n+/).map((p) => p.trim()).filter(Boolean);
  const out: string[] = [];
  for (const p of parts) {
    if (p.length <= max) out.push(p);
    else for (let i = 0; i < p.length; i += max) out.push(p.slice(i, i + max));
  }
  return out;
}

export function speechSupported(): boolean {
  return typeof window !== "undefined" && "speechSynthesis" in window && "SpeechSynthesisUtterance" in window;
}

function germanVoice(): SpeechSynthesisVoice | undefined {
  const voices = window.speechSynthesis.getVoices();
  return voices.find((v) => v.lang === "de-DE" && v.localService) ?? voices.find((v) => v.lang?.startsWith("de"));
}

export function speak(text: string, onEnd: () => void): void {
  const synth = window.speechSynthesis;
  synth.cancel();
  const parts = chunks(speakable(text));
  const voice = germanVoice();
  parts.forEach((p, i) => {
    const u = new SpeechSynthesisUtterance(p);
    u.lang = "de-DE";
    if (voice) u.voice = voice;
    u.rate = 0.95;
    if (i === parts.length - 1) {
      u.onend = onEnd;
      u.onerror = onEnd;
    }
    synth.speak(u);
  });
  if (!parts.length) onEnd();
}

export function stopSpeaking(): void {
  if (speechSupported()) window.speechSynthesis.cancel();
}
