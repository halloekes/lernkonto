// App-Name mit Symbol. Logo (Gehirn mit Schriftzug) auf Anmeldung und Startseite, kleines Symbol im Elternbereich.
// Bilder aus dem gelieferten Symbolsatz (Quellen in design/icons/).
import { APP_NAME } from "../lib/wording";

const BASE = import.meta.env.BASE_URL;

export function Brand() {
  return (
    <div className="brand">
      <img src={`${BASE}icon-192.png`} alt="" width={22} height={22} />
      <span>{APP_NAME}</span>
    </div>
  );
}

/** Großes Logo; der Name steht für Screenreader und Textsuche zusätzlich als Text daneben. */
export function Logo({ size }: { size: number }) {
  return (
    <div className="app-logo">
      <img src={`${BASE}sigma-brain-logo.png`} alt="" width={size} height={size} />
      <span className="sr-only">{APP_NAME}</span>
    </div>
  );
}
