// App-Name mit Symbol, oben auf Startseite, Anmeldung und im Elternbereich.
import { APP_NAME } from "../lib/wording";

export function Brand() {
  return (
    <div className="brand">
      <img src={`${import.meta.env.BASE_URL}icon.svg`} alt="" width={22} height={22} />
      <span>{APP_NAME}</span>
    </div>
  );
}
