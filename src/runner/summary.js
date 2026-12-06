// The end-of-run summary (Phase 7.7): distance against the level's target, the share of orbs collected against the star and challenge goals, the stars
// the run earned, and the mission stars it brought. Pure reading of the finished sim's tallies; nothing here feeds back into the sim.
import { LEVEL } from './config.js'
import { CHALLENGES } from './challenges.js'

/** Orbs collected, orbs she has reached (collected + gone past her) and orbs spawned, from the sim's own counters. */
export function orbTally(sim) {
  let behind = 0
  for (const o of sim.orbs) if (o.active && !o.taken && o.dist < sim.dist) behind++ // just passed, not yet counted by the despawn
  const collected = sim.orbCount
  const reached = collected + sim.orbsMissed + behind
  return { collected, reached, spawned: sim.orbsSeen }
}

const pct = (n, d) => (d > 0 ? Math.floor((100 * n) / d) : 0)

/**
 * `sim` is the sim when the run ended; `world` the runner theme. Returns the numbers the summary shows:
 *  distance / target (metres) and its %, orbPct (a finished level: of all the level's orbs, as the stars and the challenge use it; a crash: of the orbs
 *  she had reached), the goals (50 % / 75 % for 2 / 3 stars, and the world's own "collect 90 %" challenge when it has one), and the stars earned.
 */
export function runSummary(sim, world, worldId) {
  const done = sim.phase === 'complete'
  const t = orbTally(sim)
  const target = world.finishDistance
  const ch = CHALLENGES[worldId]
  return {
    done, endless: !!sim.endless,
    distance: Math.floor(sim.dist), target, distancePct: Math.min(100, pct(sim.dist, target)), toGo: Math.max(0, Math.ceil(target - sim.dist)),
    orbs: t.collected, orbsOf: done ? t.spawned : t.reached, orbPct: done ? pct(t.collected, t.spawned) : pct(t.collected, t.reached),
    goals: { two: Math.round(LEVEL.twoStars * 100), three: Math.round(LEVEL.threeStars * 100), challenge: ch?.unit === '%' ? ch.goal : null },
    stars: done ? sim.stars : 0,
  }
}
