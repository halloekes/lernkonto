import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../../lib/api";
import { BACKUP_WARN_BYTES, dayWord, formatBytes, shortDate } from "../../lib/format";
import { supabase } from "../../lib/supabase";
import type { Child } from "./Parent";
import { TeamCard, type Team } from "../../components/TeamCard";
import { AURA, AURA_SYSTEM, aura, auraBadge, STUCK_TITLE, TODAY_PARENT, type TodayState } from "../../lib/wording";
import { AuraForm } from "../../components/AuraForm";
import { OtherEntryLine, type OtherRow } from "../../components/OtherEntries";
import { ManualList } from "../../components/ManualList";
import { WishProposals } from "../../components/WishProposals";
import { STUCK_DAYS, stuckSummary, type HelpRow, type StuckTopic } from "../../lib/help";
import { CONSOLE_USAGE_URL, monthName, percent, usd, type AiUsage } from "../../lib/aiUsage";

interface ChildStatus {
  id: string;
  display_name: string;
  exams?: { id: string; subject: string; date: string; title: string | null }[];
  streak: number;
  done_today: boolean;
  today_state?: TodayState;
  open_session_id?: string | null;
  manages: boolean;
  options: { stars_enabled: boolean };
  /** Kommt für Eltern immer, auch wenn Aura Farming fürs Kind aus ist (dann ehrlich: nur, was gebucht ist). */
  stars?: { balance: number; reserved: number; week?: number };
  aura_form?: number;
}

interface BackupRun {
  finished_at: string | null;
  ok: boolean;
  photo_count: number | null;
  restore_ok: boolean | null;
  details: string | null;
  repo_bytes: number | null;
}

function mondayIso(): string {
  const now = new Date();
  const berlin = new Date(now.toLocaleString("en-US", { timeZone: "Europe/Berlin" }));
  const wd = (berlin.getDay() + 6) % 7;
  berlin.setDate(berlin.getDate() - wd);
  return `${berlin.getFullYear()}-${String(berlin.getMonth() + 1).padStart(2, "0")}-${String(berlin.getDate()).padStart(2, "0")}`;
}

export default function Overview({ children }: { children: Child[] }) {
  const [status, setStatus] = useState<ChildStatus[]>([]);
  const [weekCounts, setWeekCounts] = useState<Record<string, number>>({});
  const [stuck, setStuck] = useState<Record<string, StuckTopic[]>>({});
  const [flagged, setFlagged] = useState<{ id: string; child_id: string; date: string; subject: string }[]>([]);
  const [backup, setBackup] = useState<BackupRun | null | undefined>(undefined);
  const [lastOkBackup, setLastOkBackup] = useState<BackupRun | null>(null);
  const [error, setError] = useState("");
  const [team, setTeam] = useState<Team | null>(null);
  const [aiUsage, setAiUsage] = useState<AiUsage | null>(null);
  const [aiError, setAiError] = useState("");
  const [otherRows, setOtherRows] = useState<OtherRow[]>([]);

  const load = useCallback(async () => {
    try {
      const r = await api<{ children: ChildStatus[]; team?: Team | null; is_owner?: boolean }>("today");
      setStatus(r.children);
      setTeam(r.team ?? null);
      // KI-Verbrauch nur fürs Hauptkonto (der Server prüft das ebenfalls)
      if (r.is_owner) {
        api<AiUsage>("ai_usage").then((u) => {
          setAiUsage(u);
          setAiError("");
        }).catch((e) => setAiError((e as Error).message));
      }
    } catch (e) {
      setError((e as Error).message);
    }
    const { data: week } = await supabase.from("sessions").select("child_id").eq("status", "completed").gte("date", mondayIso());
    const counts: Record<string, number> = {};
    for (const s of week ?? []) counts[s.child_id] = (counts[s.child_id] ?? 0) + 1;
    setWeekCounts(counts);
    // Anders gelernt: Einträge der letzten 14 Tage (RLS: nur Eltern der Familie)
    const since14 = new Date(Date.now() - 14 * 86400000).toISOString().slice(0, 10);
    const { data: ol } = await supabase.from("other_learning").select("id, child_id, date, kind, note, status")
      .gte("date", since14).order("date", { ascending: false });
    setOtherRows((ol ?? []) as OtherRow[]);
    // Hier hängt’s gerade: Hilfe-Verläufe der letzten 14 Tage (RLS: nur Eltern der Familie)
    const since = new Date(Date.now() - STUCK_DAYS * 86400000).toISOString().slice(0, 10);
    const { data: hr } = await supabase.from("task_help").select("child_id, session_id, date, subject, topic, status, created_at").gte("date", since);
    const byChild: Record<string, HelpRow[]> = {};
    for (const r of (hr ?? []) as HelpRow[]) (byChild[r.child_id] ??= []).push(r);
    setStuck(Object.fromEntries(Object.entries(byChild).map(([k, rows]) => [k, stuckSummary(rows)])));
    const { data: fl } = await supabase.from("sessions").select("id, child_id, date, subject").eq("flagged", true).order("date", { ascending: false }).limit(5);
    setFlagged(fl ?? []);
    const { data: runs } = await supabase.from("backup_runs").select("finished_at, ok, photo_count, restore_ok, details, repo_bytes").order("started_at", { ascending: false }).limit(1);
    setBackup((runs?.[0] as BackupRun) ?? null);
    const { data: okRuns } = await supabase.from("backup_runs").select("finished_at, ok, photo_count, restore_ok, details, repo_bytes").eq("ok", true).order("started_at", { ascending: false }).limit(1);
    setLastOkBackup((okRuns?.[0] as BackupRun) ?? null);
  }, []);

  useEffect(() => {
    load();
  }, [load, children.length]);

  const name = (id: string) => children.find((c) => c.id === id)?.display_name ?? "";

  return (
    <>
      {error && <p className="error" role="alert">{error}</p>}
      {flagged.length > 0 && (
        <div className="notice">
          <strong>Bitte ansehen:</strong> Die KI hat in diesen Einheiten Anzeichen von Belastung bemerkt und nicht weitergeübt.
          <ul>
            {flagged.map((f) => (
              <li key={f.id}><Link to={`/eltern/einheiten/${f.id}`}>{name(f.child_id)} · {f.subject} · {f.date}</Link></li>
            ))}
          </ul>
        </div>
      )}

      {aiUsage?.warn && (
        <p className="notice" role="alert" data-testid="ai-budget-warning">
          ⚠️ Der geschätzte KI-Verbrauch liegt bei <strong>{percent(aiUsage.ratio)}</strong> des Monatsbudgets ({usd(aiUsage.total_micro)} von {usd(aiUsage.budget_micro)}).
          Verbindlich ist die <a href={CONSOLE_USAGE_URL} target="_blank" rel="noreferrer">Anthropic Console</a>; das Budget änderst du unter <Link to="/eltern/einstellungen">Einstellungen</Link>.
        </p>
      )}

      <WishProposals children={children} />
      <OpenRedemptions children={children} onChanged={load} />
      {team && (team.reached
        ? <p className="notice" role="status">Teamziel erreicht 🎉 {team.units} von {team.of}{team.reward && <> – {team.reward}</>}</p>
        : <TeamCard team={team} />)}

      {children.length === 0 && (
        <div className="page">
          <h2>Noch keine Kinder angelegt</h2>
          <p>Leg unter <Link to="/eltern/konten">Konten</Link> die Kinderkonten an.</p>
        </div>
      )}

      {status.map((c) => (
        <section className="card" key={c.id}>
          <div className="row">
            <h2 style={{ margin: 0, fontSize: "1.1rem" }}>{c.display_name}</h2>
            <span className="spacer" />
            {(() => {
              const st: TodayState = c.today_state ?? (c.done_today ? "done" : "none");
              const label = <span className={st === "done" ? "success" : "muted"} data-testid="parent-today-state" data-state={st}>{TODAY_PARENT[st]}</span>;
              return st === "started" && c.open_session_id ? <Link to={`/eltern/einheiten/${c.open_session_id}`}>{label}</Link> : label;
            })()}
          </div>
          {c.stars && (
            <div className="row parent-aura" aria-label={`Aura von ${c.display_name}`}>
              <span className="balance star-chip"><span className="marker">{auraBadge(c.stars.balance)}</span></span>
              <span className="small">
                <strong>+{aura(c.stars.week ?? 0)}</strong> diese Woche
                {c.stars.reserved > 0 && <> · {aura(c.stars.reserved)} reserviert für offene Wünsche</>}
              </span>
            </div>
          )}
          {typeof c.aura_form === "number" && <AuraForm percent={c.aura_form} />}
          <div className="stats">
            <span>Serie: <strong>{c.streak} {dayWord(c.streak)}</strong></span>
            <span>Einheiten diese Woche: <strong>{weekCounts[c.id] ?? 0}</strong></span>
          </div>
          {!c.options.stars_enabled && c.manages && (
            <p className="small muted aura-off" style={{ margin: "6px 0" }}>
              {AURA_SYSTEM} ist aus – {c.display_name} sieht das nicht. Solange es aus ist, kommt keine neue {AURA} dazu.{" "}
              <Link to="/eltern/einstellungen">Einstellungen</Link>
            </p>
          )}
          {otherRows.filter((o) => o.child_id === c.id).map((o) => (
            <OtherEntryLine key={o.id} row={o} canRevoke={c.manages} onChanged={load} />
          ))}
          {(stuck[c.id] ?? []).length > 0 && <StuckList topics={stuck[c.id]} />}
          {c.exams && c.exams.length > 0 && (
            <div className="small">
              Nächste Arbeiten: {c.exams.map((e) => `${e.subject} (${shortDate(e.date)})`).join(" · ")}
            </div>
          )}
          <p className="row">
            <Link className="button secondary" to={`/eltern/einheiten?kind=${c.id}`}>Einheiten ansehen</Link>
          </p>
        </section>
      ))}

      <section className="card" aria-label="Aura-Nachträge">
        <ManualList children={children} limit={5} />
        <p className="small" style={{ margin: "6px 0 0" }}><Link to="/eltern/aura">Aura-Regeln und nachtragen</Link></p>
      </section>

      {(aiUsage || aiError) && <AiUsageCard usage={aiUsage} error={aiError} />}

      <section className="card">
        <h2 style={{ margin: "0 0 6px", fontSize: "1.05rem" }}>Sicherung</h2>
        {backup === undefined ? (
          <p className="muted">Lädt …</p>
        ) : !lastOkBackup ? (
          <p className="muted">Noch keine erfolgreiche Sicherung.{backup && !backup.ok ? ` Letzter Versuch fehlgeschlagen: ${backup.details ?? ""}` : ""}</p>
        ) : (
          <p>
            Letzte erfolgreiche Sicherung: <strong>{new Date(lastOkBackup.finished_at ?? "").toLocaleString("de-DE")}</strong>, {lastOkBackup.photo_count ?? 0} Fotos gesichert
            {lastOkBackup.restore_ok ? ", Test-Wiederherstellung erfolgreich." : "."}
            {backup && !backup.ok && <><br /><span className="error">Letzter Lauf fehlgeschlagen: {backup.details}</span></>}
          </p>
        )}
        {lastOkBackup?.repo_bytes != null && (
          lastOkBackup.repo_bytes >= BACKUP_WARN_BYTES ? (
            <p className="error" role="alert">
              ⚠️ Das Sicherungs-Repo ist {formatBytes(lastOkBackup.repo_bytes)} groß. GitHub empfiehlt höchstens 1 GB, ab 5 GB wird es kritisch.
              Die Sicherung läuft weiter. Bitte zeitnah ein zweites Sicherungsziel für die Fotos einrichten (siehe Übergabe, Abschnitt 5).
            </p>
          ) : (
            <p className="small muted" style={{ margin: "4px 0 0" }}>
              Größe der Sicherung: {formatBytes(lastOkBackup.repo_bytes)} (Warnung ab 1 GB).
            </p>
          )
        )}
      </section>

    </>
  );
}

interface OpenRedemption { id: string; child_id: string; stars: number; requested_at: string; wishes: { title: string; emoji: string | null } | null }

/** Offene Einlösungen der Kinder, die ich verwalte: bestätigen oder mit einem Satz ablehnen (SPEC-belohnungen 3). */
function OpenRedemptions({ children, onChanged }: { children: Child[]; onChanged: () => void }) {
  const [open, setOpen] = useState<OpenRedemption[]>([]);
  const [note, setNote] = useState<Record<string, string>>({});
  const [confirming, setConfirming] = useState<OpenRedemption | null>(null);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const mine = children.filter((c) => c.manages).map((c) => c.id);
  const key = mine.join(",");

  const load = useCallback(async () => {
    if (!key) return setOpen([]);
    const { data } = await supabase.from("wish_redemptions").select("id, child_id, stars, requested_at, wishes(title, emoji)")
      .eq("status", "requested").in("child_id", key.split(",")).order("requested_at");
    setOpen((data ?? []) as unknown as OpenRedemption[]);
  }, [key]);
  useEffect(() => {
    load();
  }, [load]);

  async function decide(r: OpenRedemption, approve: boolean) {
    setConfirming(null);
    setError("");
    setBusy(r.id);
    const { error } = await supabase.rpc("decide_redemption", { p_redemption: r.id, p_approve: approve, p_note: note[r.id]?.trim() || null });
    setBusy("");
    if (error) setError("Das hat nicht geklappt.");
    load();
    onChanged();
  }

  if (!open.length) return null;
  const name = (id: string) => children.find((c) => c.id === id)?.display_name ?? "";
  return (
    <section className="card" aria-label="Wünsche einlösen">
      <h2 style={{ margin: "0 0 6px", fontSize: "1.05rem" }}>Wünsche zum Einlösen</h2>
      {open.map((r) => (
        <div key={r.id} style={{ padding: "8px 0", borderBottom: "1px solid var(--line)" }}>
          <strong>{name(r.child_id)}</strong> möchte {r.wishes?.emoji && <span aria-hidden="true">{r.wishes.emoji} </span>}<strong>{r.wishes?.title ?? "einen Wunsch"}</strong> einlösen ({aura(r.stars)})
          <label htmlFor={`n${r.id}`} className="sr-only">Satz ans Kind (optional)</label>
          <input id={`n${r.id}`} type="text" maxLength={140} placeholder="Ein Satz ans Kind (optional)" value={note[r.id] ?? ""}
            onChange={(e) => setNote({ ...note, [r.id]: e.target.value })} style={{ marginTop: 6 }} />
          <p className="row" style={{ margin: "6px 0 0" }}>
            <button disabled={busy === r.id} onClick={() => setConfirming(r)}>Bestätigen</button>
            <button className="secondary" disabled={busy === r.id} onClick={() => decide(r, false)}>Ablehnen</button>
          </p>
        </div>
      ))}
      {error && <p className="error" role="alert">{error}</p>}
      {confirming && (
        <dialog open aria-labelledby="fulfil-title">
          <h2 id="fulfil-title" style={{ marginTop: 0 }}>Erfüllt (bei Geld: ausgezahlt)?</h2>
          <p>
            {name(confirming.child_id)} löst {confirming.wishes?.emoji && <span aria-hidden="true">{confirming.wishes.emoji} </span>}
            <strong>{confirming.wishes?.title ?? "einen Wunsch"}</strong> für {aura(confirming.stars)} ein. Bestätige erst, wenn du den Wunsch
            erfüllt hast – bei Taschengeld also, wenn das Geld ausgezahlt ist.
          </p>
          <p className="row">
            <button onClick={() => decide(confirming, true)}>Ja, erfüllt</button>
            <button className="secondary" onClick={() => setConfirming(null)}>Abbrechen</button>
          </p>
        </dialog>
      )}
    </section>
  );
}

/** KI-Verbrauch im laufenden Monat (nur Hauptkonto): Schätzung aus ai_calls, verbindlich ist die Anthropic Console. */
function AiUsageCard({ usage, error }: { usage: AiUsage | null; error: string }) {
  if (!usage) {
    return (
      <section className="card" aria-label="KI-Verbrauch">
        <h2 style={{ margin: "0 0 6px", fontSize: "1.05rem" }}>KI-Verbrauch</h2>
        <p className="error">{error}</p>
      </section>
    );
  }
  const pct = Math.min(100, Math.round(usage.ratio * 100));
  return (
    <section className="card" aria-label="KI-Verbrauch" data-testid="ai-usage">
      <h2 style={{ margin: "0 0 6px", fontSize: "1.05rem" }}>KI-Verbrauch im {monthName(usage.month)}</h2>
      <p style={{ margin: "0 0 6px" }}>
        <strong>{usd(usage.total_micro)}</strong> von {usd(usage.budget_micro)} Monatsbudget ({percent(usage.ratio)})
      </p>
      <div className={usage.warn ? "budget-bar warn" : "budget-bar"} role="meter" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct}
        aria-label={`${percent(usage.ratio)} des Monatsbudgets`}>
        <span style={{ width: `${pct}%` }} />
      </div>
      <div className="stats">
        {usage.per_child.map((c) => <span key={c.id}>{c.name || "Kind"}: <strong>{usd(c.micro)}</strong></span>)}
        <span>Ø pro abgeschlossener Einheit: <strong>{usage.avg_per_unit_micro === null ? "–" : usd(usage.avg_per_unit_micro)}</strong>{usage.units_completed > 0 && <> ({usage.units_completed})</>}</span>
        <span>KI-Aufrufe heute: <strong>{usage.calls_today}</strong></span>
      </div>
      {usage.unknown_models.length > 0 && (
        <p className="small error" style={{ margin: "6px 0 0" }}>
          Für {usage.unknown_models.map((m) => `„${m.model}“ (${m.calls} Aufrufe)`).join(", ")} ist kein Preis hinterlegt. Diese Aufrufe fehlen in der Summe.
          Preise trägst du unter <Link to="/eltern/einstellungen">Einstellungen → KI-Kosten</Link> ein.
        </p>
      )}
      {usage.missing_prices.length > 0 && (
        <p className="small error" style={{ margin: "6px 0 0" }}>
          Für das eingestellte Modell {usage.missing_prices.map((m) => `„${m}“`).join(" und ")} fehlt der Preis. Bitte unter <Link to="/eltern/einstellungen">Einstellungen → KI-Kosten</Link> nachtragen.
        </p>
      )}
      <p className="small muted" style={{ margin: "8px 0 0" }}>
        Schätzung aus der App. Verbindlich ist die <a href={CONSOLE_USAGE_URL} target="_blank" rel="noreferrer">Anthropic Console</a>.
        {" "}Preise Stand {usage.prices_checked_on.split("-").reverse().join(".")}.
      </p>
    </section>
  );
}

/** „Hier hängt’s gerade“: Themen, bei denen das Kind in den letzten 14 Tagen ausführliche Hilfe gebraucht hat. */
function StuckList({ topics }: { topics: StuckTopic[] }) {
  const label = { understood: "am Ende verstanden ✓", parents: "noch nicht verstanden – am besten mit dir anschauen", open: "Erklärung noch offen" } as const;
  return (
    <div className="stuck" aria-label={STUCK_TITLE}>
      <strong className="small">{STUCK_TITLE}</strong> <span className="small muted">(letzte {STUCK_DAYS} Tage)</span>
      <ul>
        {topics.map((t) => (
          <li key={`${t.subject}|${t.topic}`} className="small">
            <Link to={`/eltern/einheiten/${t.session_id}`}>{t.subject}: {t.topic}</Link>
            {" "}– {t.times}× Hilfe, zuletzt {shortDate(t.last_date)} – <span className={t.outcome === "understood" ? "success" : t.outcome === "parents" ? "warn-text" : "muted"}>{label[t.outcome]}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
