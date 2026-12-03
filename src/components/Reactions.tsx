// Reaktionen der Eltern auf abgeschlossene Einheiten (SPEC-belohnungen 4). Feste Auswahl plus ein Satz.
// Der Satz geht nie an die KI.
import { useCallback, useEffect, useState } from "react";
import { supabase } from "../lib/supabase";
import { REACTION_EMOJIS, reactionLine } from "../lib/reactions";

export interface ChildReaction { id: string; emoji: string; message: string | null; subject: string; parent_name: string }

/** Startseite des Kindes: neue Reaktionen zeigen und danach als gesehen markieren. */
export function NewReactions({ reactions }: { reactions: ChildReaction[] }) {
  const key = reactions.map((r) => r.id).join(",");
  useEffect(() => {
    if (!key) return;
    supabase.rpc("mark_reactions_seen", { p_ids: key.split(",") }).then(() => {});
  }, [key]);
  if (!reactions.length) return null;
  return (
    <>
      {reactions.map((r) => (
        <section key={r.id} className="card reaction-card" role="status">
          <p style={{ margin: 0 }}><strong>{reactionLine(r)}</strong></p>
          {r.message && <p className="hand" style={{ margin: "6px 0 0" }}>{r.message}</p>}
        </section>
      ))}
    </>
  );
}

interface Row { id: string; parent_id: string; emoji: string; message: string | null; profiles: { display_name: string } | null }

/** Elternbereich, Detail einer abgeschlossenen Einheit: eigene Reaktion geben/ändern, andere sehen. */
export function ReactionPicker({ sessionId, myId }: { sessionId: string; myId: string }) {
  const [rows, setRows] = useState<Row[]>([]);
  const [emoji, setEmoji] = useState("");
  const [message, setMessage] = useState("");
  const [msg, setMsg] = useState("");
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    const { data } = await supabase.from("reactions")
      .select("id, parent_id, emoji, message, profiles!reactions_parent_id_fkey(display_name)").eq("session_id", sessionId);
    const list = (data ?? []) as unknown as Row[];
    setRows(list);
    const mine = list.find((r) => r.parent_id === myId);
    setEmoji(mine?.emoji ?? "");
    setMessage(mine?.message ?? "");
  }, [sessionId, myId]);
  useEffect(() => {
    load();
  }, [load]);

  async function save() {
    setError("");
    setMsg("");
    if (!emoji) return setError("Bitte wähl ein Symbol.");
    const mine = rows.find((r) => r.parent_id === myId);
    const text = message.trim() || null;
    const { error } = mine
      ? await supabase.from("reactions").update({ emoji, message: text }).eq("id", mine.id)
      : await supabase.from("reactions").insert({ session_id: sessionId, parent_id: myId, emoji, message: text });
    if (error) return setError("Speichern hat nicht geklappt.");
    setMsg("Gespeichert. Das Kind sieht es beim nächsten Öffnen.");
    load();
  }

  const others = rows.filter((r) => r.parent_id !== myId);
  return (
    <div className="reaction-picker">
      <h3>Deine Reaktion</h3>
      {others.map((r) => (
        <p key={r.id} className="small">{r.profiles?.display_name}: {r.emoji}{r.message && <> „{r.message}“</>}</p>
      ))}
      <div className="row" role="radiogroup" aria-label="Symbol wählen" style={{ flexWrap: "wrap", gap: 6 }}>
        {REACTION_EMOJIS.map((e) => (
          <button key={e} type="button" role="radio" aria-checked={emoji === e} className={emoji === e ? "emoji-pick on" : "emoji-pick"} onClick={() => setEmoji(e)}>{e}</button>
        ))}
      </div>
      <label htmlFor={`rm-${sessionId}`}>Ein Satz ans Kind <span className="hint-label">(optional, höchstens 140 Zeichen)</span></label>
      <input id={`rm-${sessionId}`} type="text" maxLength={140} value={message} onChange={(e) => setMessage(e.target.value)} placeholder="z. B. Toll, wie du drangeblieben bist!" />
      {error && <p className="error" role="alert">{error}</p>}
      {msg && <p className="success" role="status">{msg}</p>}
      <p><button type="button" onClick={save}>{rows.some((r) => r.parent_id === myId) ? "Reaktion ändern" : "Reaktion senden"}</button></p>
    </div>
  );
}

/** Mein Heft: alle Reaktionen zu einer Einheit, dauerhaft. */
export function HeftReactions({ sessionId }: { sessionId: string }) {
  const [list, setList] = useState<ChildReaction[]>([]);
  useEffect(() => {
    supabase.rpc("my_reactions", { p_session: sessionId }).then(({ data }) => setList((data ?? []) as ChildReaction[]));
  }, [sessionId]);
  if (!list.length) return null;
  return (
    <>
      <h3>Reaktionen</h3>
      {list.map((r) => (
        <p key={r.id} style={{ margin: "4px 0" }}>
          {reactionLine(r)}{r.message && <><br /><span className="hand">{r.message}</span></>}
        </p>
      ))}
    </>
  );
}
