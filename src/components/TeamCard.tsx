// Teamziel (SPEC-belohnungen 6): gemeinsamer Fortschritt aller Kinder, ohne Aufschlüsselung.
export interface Team { units: number; of: number; reward: string | null; reached: boolean }

export function TeamCard({ team, justReached = false }: { team: Team; justReached?: boolean }) {
  const pct = Math.min(100, Math.round((team.units / team.of) * 100));
  return (
    <section className="card team-card" aria-label="Teamziel">
      {team.reached ? (
        <p style={{ margin: 0 }}>
          <strong>{justReached ? "Ihr habt das Teamziel geschafft! 🎉" : "Teamziel geschafft! 🎉"}</strong>
          {team.reward && <> Zusammen habt ihr euch das verdient: <strong>{team.reward}</strong></>}
        </p>
      ) : (
        <p style={{ margin: 0 }}>
          <strong>Teamziel: {team.units} von {team.of}</strong> – zusammen schafft ihr {team.reward ? <strong>{team.reward}</strong> : "das"}!
        </p>
      )}
      <div className="meter" role="progressbar" aria-valuemin={0} aria-valuemax={team.of} aria-valuenow={team.units} aria-label="Gemeinsamer Fortschritt">
        <span style={{ width: `${pct}%` }} />
      </div>
    </section>
  );
}
