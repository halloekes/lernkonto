// HTTP-Helfer: CORS, JSON-Antworten, Fehler mit kindgerechter Meldung.

export const corsHeaders: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-sigma-api",
  "Access-Control-Allow-Methods": "POST, GET, OPTIONS",
};

export class HttpError extends Error {
  constructor(public status: number, public userMessage: string, public detail?: string) {
    super(detail ?? userMessage);
  }
}

export function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json; charset=utf-8" },
  });
}

/** Einheitlicher Rahmen: CORS-Preflight, JSON-Body parsen, Fehler abfangen. Keine Inhalte loggen. */
export function serve(handler: (req: Request, body: Record<string, unknown>) => Promise<Response>) {
  Deno.serve(async (req) => {
    if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
    try {
      let body: Record<string, unknown> = {};
      if (req.method === "POST") {
        const text = await req.text();
        if (text) {
          try {
            body = JSON.parse(text);
          } catch {
            throw new HttpError(400, "Die Anfrage war ungültig.");
          }
        }
      }
      return await handler(req, body);
    } catch (err) {
      if (err instanceof HttpError) {
        if (err.status >= 500) console.error(`[${err.status}] ${err.detail ?? err.userMessage}`);
        return json({ error: err.userMessage }, err.status);
      }
      console.error("unerwarteter Fehler:", err instanceof Error ? err.message : String(err));
      return json({ error: "Da ist etwas schiefgelaufen. Versuch es gleich noch einmal." }, 500);
    }
  });
}

export function str(body: Record<string, unknown>, key: string, opts: { min?: number; max?: number; optional?: boolean } = {}): string {
  const v = body[key];
  if (v === undefined || v === null || v === "") {
    if (opts.optional) return "";
    throw new HttpError(400, "Es fehlt eine Angabe.", `missing ${key}`);
  }
  if (typeof v !== "string") throw new HttpError(400, "Die Anfrage war ungültig.", `bad ${key}`);
  const s = v.trim();
  if (opts.min !== undefined && s.length < opts.min) throw new HttpError(400, "Die Angabe ist zu kurz.", `short ${key}`);
  if (opts.max !== undefined && s.length > opts.max) throw new HttpError(400, "Die Angabe ist zu lang.", `long ${key}`);
  return s;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function uuid(body: Record<string, unknown>, key: string): string {
  const v = body[key];
  if (typeof v !== "string" || !UUID_RE.test(v)) throw new HttpError(400, "Die Anfrage war ungültig.", `bad uuid ${key}`);
  return v;
}
