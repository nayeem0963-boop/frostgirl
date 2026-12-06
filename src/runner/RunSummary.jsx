// The end-of-run world-progress summary (7.7): distance against the level's target, orbs against the star and challenge goals, stars, mission stars.
// Reads `summary` (summary.js) and the locker; the only action is "Claim" for mission stars that are ready.
const Bar = ({ pct, marks = [], met }) => (
  <span className={`runner-sum-bar${met ? ' goalmet' : ''}`} role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.min(100, pct)}>
    <i style={{ width: `${Math.min(100, pct)}%` }} />
    {marks.map((m) => <em key={m.l} data-l={m.l} style={{ left: `${m.at}%` }} />)}
  </span>
)

export function RunSummary({ summary: s, missionsDone = [], readyStars, readyCount, onClaim }) {
  const goalsOrb = [{ at: s.goals.two, l: '★★' }, { at: s.goals.three, l: '★★★' }, ...(s.goals.challenge ? [{ at: s.goals.challenge, l: '◆ ' + s.goals.challenge + '%' }] : [])]
  const nextGoal = [s.goals.two, s.goals.three, s.goals.challenge].filter(Boolean).find((g) => s.orbPct < g)
  return (
    <div className="runner-summary" data-testid="run-summary">
      {!s.endless && (
        <div className="runner-sum-row" data-testid="sum-distance">
          <span className="runner-sum-head"><span>Distance</span><span>{s.distance} / {s.target} m <small>{s.done ? '· finished' : `· ${s.toGo} m to go`}</small></span></span>
          <Bar pct={s.distancePct} met={s.done} />
        </div>
      )}
      <div className="runner-sum-row" data-testid="sum-orbs">
        <span className="runner-sum-head"><span>Orbs</span><span>{s.orbs} / {s.orbsOf} · {s.orbPct}%{nextGoal ? <small> · next goal {nextGoal}%</small> : <small> · all goals met</small>}</span></span>
        <Bar pct={s.orbPct} marks={goalsOrb} met={!nextGoal} />
      </div>
      {!s.endless && (
        <p className="runner-sum-stars" data-testid="sum-stars" style={{ margin: '14px 0 0' }}>
          {s.done ? <>Stars this run: {'★'.repeat(s.stars)}{'☆'.repeat(3 - s.stars)}{s.stars < 3 && <small> · {s.stars === 1 ? `${s.goals.two}% of the orbs for ★★` : `${s.goals.three}% of the orbs for ★★★`}</small>}</> : <>Finish the level to earn ★ · 1 for finishing, more for orbs</>}
        </p>
      )}
      {(missionsDone.length > 0 || readyCount > 0) && (
        <div className="runner-sum-missions" data-testid="sum-missions">
          {missionsDone.map((m) => <div key={m.id} data-testid="mission-done">◆ Mission complete: {m.title} · ✦{m.reward}</div>)}
          {readyCount > 0 && <button className="runner-claim" data-testid="sum-claim" onClick={onClaim}>Claim ✦{readyStars}{readyCount > 1 ? ` (${readyCount} missions)` : ''}</button>}
        </div>
      )}
    </div>
  )
}
