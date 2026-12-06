// Missions and the Locker's save (Phase 7.6). Pure rules plus a thin localStorage wrapper that never throws.
// What a mission counts comes from the simulation's own tallies for the run (sim.orbCount, sim.powerCount, sim.stats, sim.dist: all counted
// inside the fixed step, so the same seed and inputs always give the same numbers); this file only turns a finished run into progress.
// Missions pay stars (✦) that buy cosmetics (cosmetics.js). Nothing here touches movement, collisions, the generator, power-up timers or scoring.
// Auto play (the bot) never reports a run, so it can neither complete missions nor earn stars.
import { COSMETICS, DEFAULT_EQUIPPED, cosmeticById } from './cosmetics.js'

export const LOCKER_KEY = 'frost-runner-locker-v1'

/**
 * @typedef {{id:string,title:string,type:'SINGLE_RUN'|'CUMULATIVE'|'SKILL',targetValue:number,currentValue:number,rewardStars:number,completed:boolean,claimed:boolean}} Mission
 * SINGLE_RUN: the best of any one run counts (e.g. 25 orbs in one run). CUMULATIVE: it adds up over every run. SKILL: like SINGLE_RUN, but about how well she ran.
 */
export const MISSIONS = [
  { id: 'orbs-run-25', title: 'Collect 25 orbs in one run', type: 'SINGLE_RUN', metric: 'orbs', target: 25, reward: 10 },
  { id: 'dist-run-800', title: 'Run 800 m in one run', type: 'SINGLE_RUN', metric: 'distance', target: 800, reward: 15 },
  { id: 'power-run-3', title: 'Pick up 3 power-ups in one run', type: 'SINGLE_RUN', metric: 'powerUps', target: 3, reward: 15 },
  { id: 'orbs-total-150', title: 'Collect 150 orbs in total', type: 'CUMULATIVE', metric: 'orbs', target: 150, reward: 15 },
  { id: 'dist-total-5000', title: 'Run 5000 m in total', type: 'CUMULATIVE', metric: 'distance', target: 5000, reward: 20 },
  { id: 'power-total-15', title: 'Pick up 15 power-ups in total', type: 'CUMULATIVE', metric: 'powerUps', target: 15, reward: 20 },
  { id: 'finish-3', title: 'Finish 3 levels', type: 'CUMULATIVE', metric: 'completions', target: 3, reward: 25 },
  { id: 'smash-3', title: 'Smash 3 obstacles with Glacial Rush in one run', type: 'SKILL', metric: 'rushSmashes', target: 3, reward: 20 },
  { id: 'shield-1', title: 'Let the Shield take a hit', type: 'SKILL', metric: 'shieldBlocks', target: 1, reward: 10 },
  { id: 'close-5', title: '5 near misses in one run', type: 'SKILL', metric: 'nearMisses', target: 5, reward: 20 },
  // follow-ups: each appears once the one before it is claimed (progress is tracked from the start, so one may already be part-way when it shows up)
  { id: 'orbs-run-50', title: 'Collect 50 orbs in one run', type: 'SINGLE_RUN', metric: 'orbs', target: 50, reward: 20, after: 'orbs-run-25' },
  { id: 'dist-run-1500', title: 'Run 1500 m in one run', type: 'SINGLE_RUN', metric: 'distance', target: 1500, reward: 25, after: 'dist-run-800' },
  { id: 'power-run-5', title: 'Pick up 5 power-ups in one run', type: 'SINGLE_RUN', metric: 'powerUps', target: 5, reward: 25, after: 'power-run-3' },
  { id: 'smash-6', title: 'Smash 6 obstacles with Glacial Rush in one run', type: 'SKILL', metric: 'rushSmashes', target: 6, reward: 30, after: 'smash-3' },
  { id: 'close-10', title: '10 near misses in one run', type: 'SKILL', metric: 'nearMisses', target: 10, reward: 30, after: 'close-5' },
]

/** What a finished (non-Auto) run counts for each metric. `sim` is the simulation state when the run ended. */
export function runMetrics(sim) {
  return {
    orbs: sim.orbCount, distance: Math.floor(sim.dist), powerUps: sim.powerCount, completions: sim.phase === 'complete' && !sim.endless ? 1 : 0,
    rushSmashes: sim.stats?.rushSmashes ?? 0, shieldBlocks: sim.stats?.shieldBlocks ?? 0, nearMisses: sim.stats?.nearMisses ?? 0,
  }
}

const num = (v) => (Number.isFinite(v) && v >= 0 ? Math.min(1e9, Math.floor(v)) : 0)
export const emptyLocker = () => ({ version: 1, stars: 0, missions: {}, owned: [], equipped: { ...DEFAULT_EQUIPPED } })

/** Defensive parse: anything unexpected becomes a clean value, so a hand-edited or older save can never break the game. */
export function sanitizeLocker(raw) {
  const out = emptyLocker()
  if (!raw || typeof raw !== 'object' || raw.version !== 1) return out
  out.stars = num(raw.stars)
  for (const m of MISSIONS) {
    const r = raw.missions?.[m.id]
    if (r && typeof r === 'object') out.missions[m.id] = { value: Math.min(m.target, num(r.value)), claimed: r.claimed === true && num(r.value) >= m.target }
  }
  if (Array.isArray(raw.owned)) out.owned = [...new Set(raw.owned.filter((id) => typeof id === 'string' && cosmeticById(id)?.costStars > 0))]
  for (const cat of Object.keys(DEFAULT_EQUIPPED)) {
    const id = raw.equipped?.[cat]
    const c = typeof id === 'string' ? cosmeticById(id) : null
    if (c && c.category === cat && (c.costStars === 0 || out.owned.includes(id))) out.equipped[cat] = id // only what she actually has
  }
  return out
}

export function loadLocker(storage = globalThis.localStorage) {
  try { const t = storage?.getItem(LOCKER_KEY); return t ? sanitizeLocker(JSON.parse(t)) : emptyLocker() } catch { return emptyLocker() }
}
export function saveLocker(locker, storage = globalThis.localStorage) {
  try { storage?.setItem(LOCKER_KEY, JSON.stringify(locker)); return true } catch { return false }
}

const valueOf = (locker, m) => locker.missions[m.id]?.value ?? 0
/** A follow-up mission shows once the one before it has been claimed. */
export const isVisible = (locker, m) => !m.after || locker.missions[m.after]?.claimed === true

/** Add a finished run's numbers (`runMetrics`) to the missions. Returns a NEW locker; also `done`: ids that just reached their target. */
export function applyRun(locker, metrics) {
  const missions = { ...locker.missions }
  const done = []
  for (const m of MISSIONS) {
    const before = valueOf(locker, m)
    if (before >= m.target) continue
    const got = num(metrics[m.metric])
    const next = Math.min(m.target, m.type === 'CUMULATIVE' ? before + got : Math.max(before, got))
    missions[m.id] = { value: next, claimed: false }
    if (next >= m.target) done.push(m.id)
  }
  return { locker: { ...locker, missions }, done }
}

/** Every mission as the screen shows it (the `Mission` shape). */
export const describeMissions = (locker) => MISSIONS.filter((m) => isVisible(locker, m)).map((m) => {
  const v = valueOf(locker, m)
  return { id: m.id, title: m.title, type: m.type, targetValue: m.target, currentValue: v, rewardStars: m.reward, completed: v >= m.target, claimed: locker.missions[m.id]?.claimed === true }
})

/** Claim a finished mission's stars (once). Returns the same locker when there is nothing to claim. */
export function claimMission(locker, id) {
  const m = MISSIONS.find((q) => q.id === id)
  if (!m || !isVisible(locker, m) || valueOf(locker, m) < m.target || locker.missions[id]?.claimed) return locker
  return { ...locker, stars: locker.stars + m.reward, missions: { ...locker.missions, [id]: { value: m.target, claimed: true } } }
}
const claimList = (locker) => MISSIONS.filter((m) => isVisible(locker, m) && valueOf(locker, m) >= m.target && !locker.missions[m.id]?.claimed)
export const claimable = (locker) => claimList(locker).length
/** The stars waiting to be claimed (✦). */
export const claimableStars = (locker) => claimList(locker).reduce((n, m) => n + m.reward, 0)
/** Claim everything that is ready (a follow-up that was already done when it showed up is claimed in the next pass). Returns {locker, stars}. */
export function claimAll(locker) {
  let l = locker
  for (let pass = 0; pass < MISSIONS.length; pass++) { const ids = claimList(l).map((m) => m.id); if (!ids.length) break; for (const id of ids) l = claimMission(l, id) }
  return { locker: l, stars: l.stars - locker.stars }
}

/** Buy a cosmetic: needs the stars, is not already owned. Returns a NEW locker, or the same one when it cannot be bought. */
export function buyCosmetic(locker, id) {
  const c = cosmeticById(id)
  if (!c || c.costStars <= 0 || locker.owned.includes(id) || locker.stars < c.costStars) return locker
  return { ...locker, stars: locker.stars - c.costStars, owned: [...locker.owned, id] }
}

/** Equip a trail / shield style / cape colour that she has. (Outfits are worn through the settings.) Returns a NEW locker, or the same one. */
export function equipCosmetic(locker, id) {
  const c = cosmeticById(id)
  if (!c || c.category === 'OUTFIT' || (c.costStars > 0 && !locker.owned.includes(id))) return locker
  return { ...locker, equipped: { ...locker.equipped, [c.category]: id } }
}

export const lockerItems = COSMETICS
