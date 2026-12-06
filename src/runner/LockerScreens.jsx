// The Missions and Locker screens (Phase 7.6, clearer in 7.7): plain menus shown from the start screen, like Worlds and Settings. They only read and
// change the saved locker (missions.js) and the worn outfit; they never touch a run.
//
// Two kinds of stars, said plainly on both screens: ✦ (mission stars) are spent in the Locker; ★ (level stars) and challenge badges open the first
// five outfits. A row only offers what it can do: Equip / Buy ✦n / "✦n · k more ✦" / "needs 6★ (you have 2)", never a "Buy ✦0".
import { useState } from 'react'
import { CATEGORIES, CATEGORY_LABEL } from './cosmetics.js'

export const Wallet = ({ n }) => <span className="runner-wallet" data-testid="wallet" aria-label={`${n} stars to spend`}>✦ {n}</span>

/** A small picture of a cosmetic in its colour (a CSS shape per category, no canvas): outfit = a disc, trail = motes, shield = a ring, cape = a panel. */
export function Preview({ item, size = 'md' }) {
  const c = item.swatch
  const cls = `runner-pv runner-pv-${item.category.toLowerCase()} runner-pv-${size}${c ? '' : ' none'}`
  if (item.category === 'TRAIL') return <i className={cls} aria-hidden="true"><b style={{ background: c ?? 'transparent' }} /><b style={{ background: c ?? 'transparent' }} /><b style={{ background: c ?? 'transparent' }} /></i>
  return <i className={cls} aria-hidden="true" style={{ '--c': c ?? 'transparent' }} />
}

export function MissionsScreen({ missions, stars, ready, onClaim, onClaimAll, note, onBack }) {
  const order = (m) => (m.completed && !m.claimed ? 0 : m.claimed ? 2 : 1)
  const list = [...missions].sort((a, b) => order(a) - order(b))
  return (
    <div className="runner-screen runner-outfits runner-missions" data-screen="missions">
      <h2>Missions</h2>
      <p className="runner-hint"><Wallet n={stars} /> to spend in the Locker · missions only count real runs, not Auto play</p>
      {note && <p className="runner-claimnote" role="status" data-testid="claim-note">{note}</p>}
      {ready.count > 1 && <button className="runner-claim runner-claimall" data-testid="claim-all" onClick={onClaimAll}>Claim all · ✦{ready.stars}</button>}
      <ul className="runner-outfit-list">
        {list.map((m) => (
          <li key={m.id}>
            <div className={`runner-mission${m.completed ? ' done' : ''}${m.claimed ? ' claimed' : ''}`} data-mission={m.id} data-done={m.completed} data-claimed={m.claimed}>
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
      <p className="runner-hint">Claim a mission and its follow-up appears</p>
      <button className="runner-btn" onClick={onBack} autoFocus>Back</button>
    </div>
  )
}

const meta = (c) => (c.state === 'equipped' ? '✓ Equipped' : c.state === 'owned' ? 'Equip' : c.state === 'buy' ? `Buy ✦${c.costStars}` : c.state === 'poor' ? `✦${c.costStars} · ${c.hint}` : `🔒 needs ${c.hint}`)

export function LockerScreen({ items, stars, tab, setTab, onBuy, onEquip, onBack, onOutfitSettings }) {
  const [peek, setPeek] = useState(null) // an item looked at but not (yet) worn: the loadout strip shows it in place of the worn one
  const shown = items.filter((c) => c.category === tab)
  const worn = Object.fromEntries(CATEGORIES.map((cat) => [cat, items.find((c) => c.category === cat && c.equipped)]))
  const shownLoadout = { ...worn, ...(peek ? { [peek.category]: peek } : {}) }
  const act = (c) => { setPeek(c); if (c.state === 'owned') onEquip(c); else if (c.state === 'buy') onBuy(c) }
  return (
    <div className="runner-screen runner-outfits runner-locker" data-screen="locker">
      <h2>Locker</h2>
      <p className="runner-hint"><Wallet n={stars} /> from missions · level ★ and badges open the first five outfits · looks only: same speed, size and hitbox</p>
      <div className="runner-loadout" role="tablist" aria-label="What she wears: pick a kind to change it" data-testid="loadout">
        {CATEGORIES.map((cat) => {
          const c = shownLoadout[cat]
          return (
            <button key={cat} role="tab" aria-selected={tab === cat} data-testid={`tab-${cat}`} data-cat={cat}
              className={`runner-loadout-chip${tab === cat ? ' on' : ''}${peek?.category === cat && !peek.equipped ? ' peek' : ''}`} onClick={() => { setTab(cat); setPeek(null) }}>
              {c && <Preview item={c} />}<small>{CATEGORY_LABEL[cat]}</small><b>{c?.name ?? '—'}</b>
            </button>
          )
        })}
      </div>
      <p className="runner-hint runner-peek" data-testid="peek-note" aria-live="polite">{peek && !peek.equipped ? `Preview: ${peek.name} · ${peek.state === 'owned' ? 'tap again to wear' : peek.state === 'buy' ? 'tap again to buy' : peek.state === 'poor' ? peek.hint : `needs ${peek.hint}`}` : 'Tap an item to preview it'}</p>
      <ul className="runner-outfit-list">
        {shown.map((c) => (
          <li key={c.id}>
            <button
              className={`runner-outfit${c.equipped ? ' current' : ''}${c.state === 'poor' || c.state === 'earn' ? ' locked' : ''}`} data-item={c.id} data-testid={`item-${c.id}`} data-state={c.state} data-owned={c.unlocked}
              aria-pressed={c.equipped} aria-disabled={c.state === 'poor' || c.state === 'earn'} onClick={() => act(c)} onFocus={() => setPeek(c)}
            >
              <Preview item={c} />
              <span className="runner-outfit-name">{c.name}</span>
              <span className="runner-outfit-meta">{meta(c)}</span>
            </button>
          </li>
        ))}
      </ul>
      {tab === 'OUTFIT' && <p className="runner-hint">The outfit you wear here is the one in Settings <button className="runner-link" onClick={onOutfitSettings} data-testid="to-settings">Open Settings</button></p>}
      <button className="runner-btn" onClick={onBack} autoFocus>Back</button>
    </div>
  )
}
