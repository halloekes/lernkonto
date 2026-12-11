// Wunschlisten der Kinder (SPEC-belohnungen 3). Anlegen und ändern nur für Kinder, die man verwaltet
// (RLS prüft das). Kein Löschen: „Ausblenden“ setzt active=false.
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { supabase, type Profile } from "../../lib/supabase";
import type { Child } from "./Parent";
import { AURA, AURA_SYSTEM, aura } from "../../lib/wording";
import { WishProposals } from "../../components/WishProposals";

interface Wish { id: string; child_id: string; title: string; emoji: string | null; stars: number; active: boolean }

export default function ParentWishes({ profile, children }: { profile: Profile; children: Child[] }) {
  const [wishes, setWishes] = useState<Wish[] | null>(null);
  const load = useCallback(async () => {
    const { data } = await supabase.from("wishes").select("id, child_id, title, emoji, stars, active").order("stars");
    setWishes((data ?? []) as Wish[]);
  }, []);
  useEffect(() => {
    load();
  }, [load]);

  if (!children.length) return <p className="muted">Noch keine Kinder angelegt.</p>;
  return (
    <>
      <WishProposals children={children} onChanged={load} />
      {children.map((c) => (
        <section className="page" key={c.id}>
          <h2>Wünsche von {c.display_name}</h2>
          {!c.options.stars_enabled && (
            <p className="muted small">{AURA_SYSTEM} ist für {c.display_name} ausgeschaltet. Die Liste kannst du schon vorbereiten; sichtbar wird sie erst, wenn du unter Einstellungen „{AURA_SYSTEM} ({AURA} und Wunschliste)“ einschaltest.</p>
          )}
          {!c.manages && <p className="muted small">Dieses Kind verwaltet ein anderes Elternteil. Du kannst die Liste nur ansehen.</p>}
          {wishes === null ? <p className="muted">Lädt …</p> : (
            <>
              {wishes.filter((w) => w.child_id === c.id && w.active).map((w) => <WishRow key={w.id} wish={w} editable={c.manages} onChanged={load} />)}
              {!wishes.some((w) => w.child_id === c.id && w.active) && <p className="muted">Noch keine Wünsche.</p>}
              {wishes.some((w) => w.child_id === c.id && !w.active) && (
                <details className="small" style={{ marginTop: 8 }}>
                  <summary>Ausgeblendete Wünsche</summary>
                  {wishes.filter((w) => w.child_id === c.id && !w.active).map((w) => <WishRow key={w.id} wish={w} editable={c.manages} onChanged={load} />)}
                </details>
              )}
            </>
          )}
          {c.manages && <NewWish childId={c.id} profile={profile} onChanged={load} />}
        </section>
      ))}
    </>
  );
}

function WishRow({ wish, editable, onChanged }: { wish: Wish; editable: boolean; onChanged: () => void }) {
  const [edit, setEdit] = useState(false);
  const [title, setTitle] = useState(wish.title);
  const [emoji, setEmoji] = useState(wish.emoji ?? "");
  const [stars, setStars] = useState(String(wish.stars));
  const [error, setError] = useState("");

  async function update(patch: Partial<Wish>) {
    setError("");
    const { data, error } = await supabase.from("wishes").update(patch).eq("id", wish.id).select("id");
    if (error || !data?.length) return setError("Speichern hat nicht geklappt.");
    setEdit(false);
    onChanged();
  }
  function save(e: FormEvent) {
    e.preventDefault();
    const n = Number(stars);
    if (!title.trim() || title.trim().length > 60) return setError("Der Titel braucht 1 bis 60 Zeichen.");
    if (!Number.isInteger(n) || n < 1 || n > 10000) return setError(`Der Preis liegt zwischen 1 und 10.000 ${AURA}.`);
    update({ title: title.trim(), emoji: emoji.trim() || null, stars: n });
  }

  if (!edit) {
    return (
      <div className="row" style={{ padding: "6px 0", borderBottom: "1px solid var(--line)" }}>
        <span>{wish.emoji && <span aria-hidden="true">{wish.emoji} </span>}<strong>{wish.title}</strong> · {aura(wish.stars)}</span>
        <span className="spacer" />
        {editable && (wish.active
          ? <>
            <button className="secondary" onClick={() => setEdit(true)}>Ändern</button>
            <button className="secondary" onClick={() => update({ active: false })}>Ausblenden</button>
          </>
          : <button className="secondary" onClick={() => update({ active: true })}>Wieder anzeigen</button>)}
        {error && <p className="error" role="alert">{error}</p>}
      </div>
    );
  }
  return (
    <form onSubmit={save} style={{ borderBottom: "1px solid var(--line)", paddingBottom: 10 }}>
      <WishFields title={title} setTitle={setTitle} emoji={emoji} setEmoji={setEmoji} stars={stars} setStars={setStars} id={wish.id} />
      {error && <p className="error" role="alert">{error}</p>}
      <p className="row"><button type="submit">Speichern</button><button type="button" className="secondary" onClick={() => setEdit(false)}>Abbrechen</button></p>
    </form>
  );
}

function NewWish({ childId, profile, onChanged }: { childId: string; profile: Profile; onChanged: () => void }) {
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState("");
  const [emoji, setEmoji] = useState("");
  const [stars, setStars] = useState("");
  const [error, setError] = useState("");

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError("");
    const n = Number(stars);
    if (!title.trim() || title.trim().length > 60) return setError("Der Titel braucht 1 bis 60 Zeichen.");
    if (!Number.isInteger(n) || n < 1 || n > 10000) return setError(`Der Preis liegt zwischen 1 und 10.000 ${AURA}.`);
    const { error } = await supabase.from("wishes").insert({ child_id: childId, title: title.trim(), emoji: emoji.trim() || null, stars: n, created_by: profile.id });
    if (error) return setError("Speichern hat nicht geklappt.");
    setTitle("");
    setEmoji("");
    setStars("");
    setOpen(false);
    onChanged();
  }

  if (!open) return <p><button className="secondary" onClick={() => setOpen(true)}>Wunsch hinzufügen</button></p>;
  return (
    <form onSubmit={submit}>
      <WishFields title={title} setTitle={setTitle} emoji={emoji} setEmoji={setEmoji} stars={stars} setStars={setStars} id={`new-${childId}`} />
      {error && <p className="error" role="alert">{error}</p>}
      <p className="row"><button type="submit">Hinzufügen</button><button type="button" className="secondary" onClick={() => setOpen(false)}>Abbrechen</button></p>
    </form>
  );
}

function WishFields(p: {
  id: string; title: string; setTitle: (v: string) => void; emoji: string; setEmoji: (v: string) => void; stars: string; setStars: (v: string) => void;
}) {
  return (
    <>
      <label htmlFor={`t-${p.id}`}>Wunsch</label>
      <input id={`t-${p.id}`} type="text" maxLength={60} value={p.title} onChange={(e) => p.setTitle(e.target.value)} placeholder="z. B. 5 € Taschengeld" required />
      <label htmlFor={`e-${p.id}`}>Emoji <span className="hint-label">(optional)</span></label>
      <input id={`e-${p.id}`} type="text" maxLength={8} value={p.emoji} onChange={(e) => p.setEmoji(e.target.value)} placeholder="💶" />
      <label htmlFor={`s-${p.id}`}>Preis in {AURA}</label>
      <input id={`s-${p.id}`} type="number" min={1} max={10000} value={p.stars} onChange={(e) => p.setStars(e.target.value)} required />
    </>
  );
}
