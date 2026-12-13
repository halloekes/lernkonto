// Aufrufe der Edge Function `api`. Alle Geheimnisse bleiben auf dem Server.
import { supabase, SUPABASE_KEY, SUPABASE_URL } from "./supabase";
import { createSseParser } from "./sse";
import { API_LEVEL, VERSION_HEADER } from "./version";
import { newVersionNeeded } from "./pwa";

export class ApiError extends Error {
  constructor(public status: number, message: string, public data: Record<string, unknown> = {}) {
    super(message);
  }
}

/** Fehlerantwort auswerten; „App zu alt“ (426) → neue Version übernehmen (nie mitten in einer Einheit, siehe pwa.ts). */
function fail(status: number, data: Record<string, unknown>): ApiError {
  if (status === 426 && data.reload) newVersionNeeded();
  return new ApiError(status, (data.error as string | undefined) ?? "Da ist etwas schiefgelaufen.", data);
}

async function headers(): Promise<Record<string, string>> {
  const { data } = await supabase.auth.getSession();
  const h: Record<string, string> = { "Content-Type": "application/json", apikey: SUPABASE_KEY, [VERSION_HEADER]: String(API_LEVEL) };
  if (data.session) h.Authorization = `Bearer ${data.session.access_token}`;
  return h;
}

export async function api<T = Record<string, unknown>>(route: string, body: Record<string, unknown> = {}): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${SUPABASE_URL}/functions/v1/api/${route}`, {
      method: "POST",
      headers: await headers(),
      body: JSON.stringify(body),
    });
  } catch {
    throw new ApiError(0, "Keine Verbindung. Prüf dein Internet und versuch es noch einmal.");
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw fail(res.status, data as Record<string, unknown>);
  return data as T;
}

export interface StreamEvent {
  t?: string;
  done?: boolean;
  flagged?: boolean;
  error?: string;
  follow_ups_left?: number;
  replay?: boolean;
}

/** Streamt die Erklärung; ruft onText für jedes Textstück auf. */
export async function streamExplain(
  body: Record<string, unknown>,
  onText: (t: string) => void,
): Promise<StreamEvent> {
  let res: Response;
  try {
    res = await fetch(`${SUPABASE_URL}/functions/v1/api/explain`, {
      method: "POST",
      headers: await headers(),
      body: JSON.stringify(body),
    });
  } catch {
    throw new ApiError(0, "Keine Verbindung. Prüf dein Internet und versuch es noch einmal.");
  }
  if (!res.ok || !res.body) {
    const data = await res.json().catch(() => ({}));
    throw fail(res.status, data as Record<string, unknown>);
  }
  let final: StreamEvent = {};
  const parse = createSseParser((ev) => {
    const e = ev as StreamEvent;
    if (e.t) onText(e.t);
    if (e.done || e.error) final = e;
  });
  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    parse(value);
  }
  if (final.error) throw new ApiError(500, final.error);
  return final;
}
