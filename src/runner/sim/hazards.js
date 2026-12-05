// Spiral hazards (7.4): the pure rules for centrifugal drift, wind, falling ice boulders and crevasses. No React, no three: the sim,
// the scene, the HUD and the tests all read these. The state itself lives in sim.js; this file only describes how it moves.
//
// Everything here depends on the run distance, the run time and the run's seed, never on the screen or on a setting, so a bot run
// and a human run of the same seed meet the same hazards (the Reduce motion setting only softens how the bend is *drawn*).
import { HAZARD } from '../config.js'
import { curveFor, curvature } from '../bend.js'

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v))
const smooth = (t) => { const c = clamp(t, 0, 1); return c * c * (3 - 2 * c) }

const curves = new WeakMap() // world -> { run, endless } (the same bend the renderer draws at full strength, built once)
/** The bend the *simulation* uses for a world: the world's own spiral at full strength (the comfort setting never changes physics). */
export function simCurve(world, endless = false) {
  if (!world?.spiral) return null
  let e = curves.get(world)
  if (!e) { e = {}; curves.set(world, e) }
  const k = endless ? 'endless' : 'finish'
  if (e[k] === undefined) e[k] = curveFor(world.spiral, { reduce: false, finish: endless ? null : world.finishDistance ?? null })
  return e[k]
}

/** Signed curvature (1/m; positive = the trail turns right) at a run distance. 0 on a straight world. */
export const curvatureAtDist = (world, dist, endless = false) => { const c = simCurve(world, endless); return c ? curvature(c, dist) : 0 }

/** Radius of the bend in metres (Infinity when straight). */
export const bendRadius = (kappa) => (Math.abs(kappa) < 1e-9 ? Infinity : 1 / Math.abs(kappa))

/**
 * Centrifugal drift: where the bend wants to carry her sideways (metres, + = right). Centripetal acceleration is v^2 x curvature; on a
 * right-hand bend (curvature > 0) she is carried outward = to the left. Capped at HAZARD.drift.max, well inside the gap to a lane neighbour.
 */
export function driftTarget(kappa, speed) {
  const D = HAZARD.drift
  return clamp(-kappa * speed * speed * D.gain, -D.max, D.max)
}

/** Camera roll in radians for the drawn bend: the horizon tilts into the turn (+ = roll right on a right-hand bend), softly capped. 0 with Reduce motion. */
export const ROLL_MAX = 0.05 // about 2.9 degrees
export function trackRoll(kappa, speed, reduce = false) {
  if (reduce) return 0
  return clamp(kappa * speed * speed * 0.045, -ROLL_MAX, ROLL_MAX)
}

/** Seconds from one gust's start to the next one's: 15-25 (r is a 0..1 random number). */
export const nextWindGap = (r) => HAZARD.wind.every[0] + r * (HAZARD.wind.every[1] - HAZARD.wind.every[0])
/** The strength of a gust 0..1 over its 2 s: a smooth swell and fade. p = seconds since it started blowing / duration. */
export const windEnvelope = (p) => { const x = clamp(p, 0, 1); return Math.sin(Math.PI * x) ** 2 }

/** Fresh wind state: the first gust is drawn from its own random stream. */
export const freshWind = (rand) => ({ next: nextWindGap(rand()), t: -1, dir: 1 })

/** What the HUD and the scene read: 'warn' | 'blow' | null, and the direction. */
export function windPhase(w) {
  if (w.t < 0) return null
  return w.t < HAZARD.wind.warn ? 'warn' : 'blow'
}

/** Fall progress of a boulder 0..1 from the seconds since its shadow appeared (-1 = not yet). */
export const boulderProgress = (tele) => (tele < 0 ? 0 : clamp(tele / HAZARD.boulder.telegraph, 0, 1))
export const boulderHeight = (p) => HAZARD.boulder.height * (1 - p * p) // accelerates toward the ground

export { smooth as hazardSmooth }
