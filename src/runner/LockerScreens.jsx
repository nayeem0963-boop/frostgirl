// The Missions and Locker screens (Phase 7.6): plain menus shown from the start screen, like Worlds and Settings. They only read and change the
// saved locker (missions.js) and the worn outfit; they never touch a run.
import { CATEGORIES, CATEGORY_LABEL } from './cosmetics.js'

export const Wallet = ({ n }) => <span className="runner-wallet" data-testid="wallet" aria-label={`${n} stars to spend`}>✦ {n}</span>

export function MissionsScreen({ missions, stars, onClaim, onBack }) {
  return (
    <div className="runner-screen runner-outfits runner-missions" data-screen="missions">
      <h2>Missions</h2>
      <p className="runner-hint"><Wallet n={stars} /> · missions pay stars for the Locker · they only count real runs, not Auto play</p>
      <ul className="runner-outfit-list">
        {missions.map((m) => (
          <li key={m.id}>
            <div className={`runner-mission${m.completed ? ' done' : ''}`} data-mission={m.id} data-done={m.completed} data-claimed={m.claimed}>
              <span className="runner-mission-title">{m.title}<small> · {m.type === 'CUMULATIVE' ? 'total' : m.type === 'SKILL' ? 'skill' : 'one run'}</small></span>
              <span className="runner-mission-bar" role="progressbar" aria-valuemin={0} aria-valuemax={m.targetValue} aria-valuenow={m.currentValue} aria-label={m.title}><i style={{ width: `${Math.min(100, (m.currentValue / m.targetValue) * 100)}%` }} /></span>
              <span className="runner-mission-end">
                <span data-testid={`progress-${m.id}`}>{m.currentValue} / {m.targetValue}</span>
                {m.claimed ? <span>✓ Claimed</span>
                  : m.completed ? <button className="runner-claim" data-testid={`claim-${m.id}`} onClick={() => onClaim(m.id)}>Claim ✦{m.rewardStars}</button>
                    : <span>✦{m.rewardStars}</span>}
              </span>
            </div>
          </li>
        ))}
      </ul>
      <button className="runner-btn" onClick={onBack} autoFocus>Back</button>
    </div>
  )
}

export function LockerScreen({ items, stars, tab, setTab, onBuy, onEquip, onBack }) {
  const shown = items.filter((c) => c.category === tab)
  return (
    <div className="runner-screen runner-outfits runner-locker" data-screen="locker">
      <h2>Locker</h2>
      <p className="runner-hint"><Wallet n={stars} /> · looks only: same speed, size and hitbox for everything</p>
      <div className="runner-tabs" role="tablist" aria-label="Cosmetic type">
        {CATEGORIES.map((c) => <button key={c} role="tab" aria-selected={tab === c} className={`runner-tab${tab === c ? ' on' : ''}`} data-testid={`tab-${c}`} onClick={() => setTab(c)}>{CATEGORY_LABEL[c]}</button>)}
      </div>
      <ul className="runner-outfit-list">
        {shown.map((c) => {
          const afford = stars >= c.costStars
          const owned = c.unlocked
          return (
            <li key={c.id}>
              <button
                className={`runner-outfit${c.equipped ? ' current' : ''}${!owned && !afford ? ' locked' : ''}`} data-item={c.id} data-testid={`item-${c.id}`} data-owned={owned} aria-pressed={c.equipped}
                disabled={!owned && !afford && c.costStars === 0} onClick={() => (owned ? onEquip(c) : afford && onBuy(c))}
              >
                <i className="runner-swatch" style={{ background: c.swatch ?? 'transparent', borderStyle: c.swatch ? 'solid' : 'dashed' }} aria-hidden="true" />
                <span className="runner-outfit-name">{c.name}</span>
                <span className="runner-outfit-meta">{c.equipped ? '✓ Equipped' : owned ? 'Equip' : afford ? `Buy ✦${c.costStars}` : `🔒 ✦${c.costStars}`}</span>
              </button>
            </li>
          )
        })}
      </ul>
      {tab === 'OUTFIT' && <p className="runner-hint">The first five open with level stars and challenge badges</p>}
      <button className="runner-btn" onClick={onBack} autoFocus>Back</button>
    </div>
  )
}
