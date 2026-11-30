// Aufrufe der Edge Function `api`. Alle Geheimnisse bleiben auf dem Server.
import { supabase, SUPABASE_KEY, SUPABASE_URL } from "./supabase";
import { createSseParser } from "./sse";

export class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

async function headers(): Promise<Record<string, string>> {
  const { data } = await supabase.auth.getSession();
  const h: Record<string, string> = { "Content-Type": "application/json", apikey: SUPABASE_KEY };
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
  if (!res.ok) throw new ApiError(res.status, (data as { error?: string }).error ?? "Da ist etwas schiefgelaufen.");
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
    throw new ApiError(res.status, (data as { error?: string }).error ?? "Da ist etwas schiefgelaufen.");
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
