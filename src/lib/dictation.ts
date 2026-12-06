// Diktieren mit der Spracherkennung des Geräts (Web Speech API: SpeechRecognition bzw.
// webkitSpeechRecognition). Kein eigener Server, keine Audiodaten bei uns – nur der erkannte Text
// landet im Feld. Die Erkennung selbst macht der Dienst des Browsers (Apple bzw. Google).

export const KEYBOARD_HINT = "Tipp aufs Mikrofon deiner Tastatur, um zu diktieren.";
const DENIED_KEY = "lernkonto.diktat.abgelehnt";

/** Minimaler Ausschnitt der Web-Speech-Schnittstelle, den wir brauchen. */
export interface Recognition {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  start(): void;
  stop(): void;
  abort(): void;
  onstart: (() => void) | null;
  onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
}
type RecognitionCtor = new () => Recognition;

export function recognitionCtor(w: unknown = typeof window !== "undefined" ? window : undefined): RecognitionCtor | null {
  const x = w as { SpeechRecognition?: RecognitionCtor; webkitSpeechRecognition?: RecognitionCtor } | undefined;
  return x?.SpeechRecognition ?? x?.webkitSpeechRecognition ?? null;
}

/** Zwei Textstücke mit genau einem Leerzeichen verbinden (Safari liefert Stücke ohne führendes Leerzeichen). */
export function joinPieces(a: string, b: string): string {
  const x = a.replace(/\s+$/, "");
  const y = b.trim();
  if (!x) return y;
  if (!y) return x;
  return `${x} ${y}`;
}

/** Ergebnisliste in festen und vorläufigen Text zerlegen; Stücke werden mit Leerzeichen verbunden. */
export function transcriptOf(results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }>): { final: string; interim: string } {
  let final = "";
  let interim = "";
  for (let i = 0; i < results.length; i++) {
    const r = results[i];
    const t = r[0]?.transcript ?? "";
    if (r.isFinal) final = joinPieces(final, t);
    else interim = joinPieces(interim, t);
  }
  return { final, interim };
}

/** Diktierten Text an den vorhandenen Feldinhalt anhängen (mit Leerzeichen, auf maxLength gekürzt). */
export function combine(base: string, spoken: string, max = Infinity): string {
  const s = spoken.replace(/\s+/g, " ").trim();
  if (!s) return base;
  const b = base.replace(/\s+$/, "");
  const piece = b ? `${b} ${s}` : s.charAt(0).toUpperCase() + s.slice(1);
  return piece.slice(0, max);
}

export type DictationProblem = "keyboard" | "silence" | null;

/** Fehlercodes der Web Speech API auf das abbilden, was das Kind zu sehen bekommt. */
export function problemFor(error: string): DictationProblem {
  if (error === "aborted") return null; // selbst beendet
  if (error === "no-speech") return "silence";
  return "keyboard"; // not-allowed, service-not-allowed, audio-capture, network, language-not-supported …
}

/** Bei diesen Fehlern fragen wir nicht noch einmal nach dem Mikrofon. */
export function remembersDenial(error: string): boolean {
  return error === "not-allowed" || error === "service-not-allowed";
}

export function isAndroid(ua = typeof navigator !== "undefined" ? navigator.userAgent : ""): boolean {
  return /Android/i.test(ua);
}

let deniedInMemory = false;
export function denied(): boolean {
  if (deniedInMemory) return true;
  try {
    return localStorage.getItem(DENIED_KEY) === "1";
  } catch {
    return false;
  }
}
export function setDenied(v: boolean): void {
  deniedInMemory = v;
  try {
    if (v) localStorage.setItem(DENIED_KEY, "1");
    else localStorage.removeItem(DENIED_KEY);
  } catch {
    // privater Modus: dann gilt es nur bis zum Neuladen
  }
}

/** Hat jemand die Freigabe inzwischen in den Einstellungen erteilt (oder entzogen)? Wo der Browser es verrät. */
export async function syncPermission(): Promise<void> {
  try {
    const st = await navigator.permissions?.query({ name: "microphone" as PermissionName });
    if (st?.state === "granted") setDenied(false);
    if (st?.state === "denied") setDenied(true);
  } catch {
    // Safari kennt „microphone“ hier teils nicht – dann bleibt es beim gemerkten Stand
  }
}
