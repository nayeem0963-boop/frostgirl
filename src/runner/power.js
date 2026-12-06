// Power-up orbs (7.3): Magnet, Shield, Glacial Rush and Aurora Multiplier. Pure rules and data (no React, no three), so the sim, the scene,
// the HUD and the tests all read the same numbers. The rules themselves run in sim/sim.js; this file only describes them.
//
// A power-up is a pickup inside a run: everyone who picks one up gets the same effect, there is nothing to buy and nothing is saved.

export const POWER_TYPES = ['magnet', 'shield', 'rush', 'aurora']

export const POWER = {
  magnet: { seconds: 8, radius: 12, pull: 5 }, // standard orbs within `radius` m are pulled toward Aisha (exponential lerp, `pull` per second)
  shield: { grace: 0.5 }, // one hit is absorbed; then this many seconds of invulnerability
  rush: { seconds: 4, speed: 1.4, ease: 8, graceAfter: 0.5 }, // scroll speed x1.4, obstacles smashed; `ease` = how quickly the boost settles (per second)
  aurora: { seconds: 10, multiplier: 2 }, // orb points x2
  // Spawning: one power-up orb about every 220-320 m, the type drawn by weight (Glacial Rush is the rarest). The first never comes before `first`.
  pool: 4,
  radius: 0.55, // pickup radius (a little bigger than a standard orb's 0.4)
  first: 150,
  gapMin: 220,
  gapMax: 320,
  weights: { magnet: 3, shield: 3, aurora: 3, rush: 1 },
  minRoom: 7, // a gap between two obstacle rows needs this many metres for a power-up orb (it keeps 3.2 m from each row)
  seedSalt: 0x9e3779b9, // power-ups draw from their own random stream, so adding them never changes where obstacles and standard orbs go
}

// Colours (hex strings for CSS and three): the standard orb is Cyan; the four power-ups each have their own.
export const POWER_COLORS = {
  standard: '#4deeea',
  magnet: '#ffb703',
  shield: '#0077b6',
  rush: '#00f5d4',
  aurora: '#7209b7',
}
/** A lighter accent per type (rings, particles, HUD glow), so each reads against both snow and dusk skies. */
export const POWER_ACCENT = { magnet: '#ffe08a', shield: '#9fe3ff', rush: '#b8fff3', aurora: '#f072d6' }

export const POWER_LABELS = { magnet: 'Magnet', shield: 'Shield', rush: 'Glacial Rush', aurora: 'Aurora x2' }

/** The state every run starts with (also what the HUD reads). Names follow the spec: `activePowerUps` and `scoreMultiplier`. */
export const freshPower = () => ({ magnetTimeRemaining: 0, shieldActive: false, rushTimeRemaining: 0, multiplierTimeRemaining: 0 })

/** Pick a type by weight; `not` (the previous one) is skipped so the same orb never comes twice in a row. `r` is a 0..1 random number. */
export function pickType(r, not = null) {
  const list = POWER_TYPES.filter((t) => t !== not)
  const total = list.reduce((s, t) => s + POWER.weights[t], 0)
  let x = r * total
  for (const t of list) { x -= POWER.weights[t]; if (x < 0) return t }
  return list[list.length - 1]
}

/** Metres from one power-up orb to the next (`r` is a 0..1 random number). */
export const nextPowerGap = (r) => POWER.gapMin + r * (POWER.gapMax - POWER.gapMin)

/** What the HUD shows: one entry per running power-up, with the share of its time left (0..1) and whole seconds left. Timed ones only count down; the shield stays until it is used. */
export function powerHud(active) {
  const out = []
  if (active.magnetTimeRemaining > 0) out.push({ id: 'magnet', frac: active.magnetTimeRemaining / POWER.magnet.seconds, seconds: Math.ceil(active.magnetTimeRemaining) })
  if (active.shieldActive) out.push({ id: 'shield', frac: 1, seconds: null })
  if (active.rushTimeRemaining > 0) out.push({ id: 'rush', frac: active.rushTimeRemaining / POWER.rush.seconds, seconds: Math.ceil(active.rushTimeRemaining) })
  if (active.multiplierTimeRemaining > 0) out.push({ id: 'aurora', frac: active.multiplierTimeRemaining / POWER.aurora.seconds, seconds: Math.ceil(active.multiplierTimeRemaining) })
  return out
}
/** A short string that changes only when the HUD would look different (frac in 5% steps), so React is not asked to redraw every frame. */
export const powerHudKey = (items) => items.map((i) => `${i.id}:${Math.round(i.frac * 20)}:${i.seconds ?? ''}`).join('|')
