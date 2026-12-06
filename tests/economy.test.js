// 7.7 Economy, run summary, world moods and high-contrast looks.
import test from 'node:test'
import assert from 'node:assert/strict'
import { createSim, startRun, update, STEP } from '../src/runner/sim/sim.js'
import { createBot, botStep } from '../src/runner/sim/bot.js'
import { runSummary, orbTally } from '../src/runner/summary.js'
import { emptyLocker, applyRun, claimMission, claimAll, claimable, claimableStars, describeMissions, MISSIONS } from '../src/runner/missions.js'
import { describeCosmetics } from '../src/runner/cosmetics.js'
import { emptyProgress } from '../src/runner/progress.js'
import { evaluateChallenge } from '../src/runner/challenges.js'
import { themeFor, worldIds } from '../src/worlds/runnerThemes.js'
import { obstacleLook, luminance } from '../src/runner/contrast.js'

const run = (o = {}) => ({ orbs: 0, distance: 0, powerUps: 0, completions: 0, rushSmashes: 0, shieldBlocks: 0, nearMisses: 0, ...o })
function play(seed, worldId = '01', maxSeconds = 400) {
  const sim = createSim(seed, themeFor(worldId)); startRun(sim, seed); const bot = createBot(); sim.driver = (q) => botStep(q, bot)
  for (let i = 0; i < 120 * maxSeconds && sim.phase === 'running'; i++) update(sim, STEP)
  return sim
}

test('orb tracking: collected <= reached <= spawned, the same every time, and a finished level uses all the level\'s orbs', () => {
  const a = play(3), b = play(3)
  assert.equal(a.phase, 'complete')
  const t = orbTally(a)
  assert.ok(t.collected > 0 && t.collected <= t.reached && t.reached <= t.spawned + 1, JSON.stringify(t))
  assert.deepEqual(orbTally(a), orbTally(b))
  const s = runSummary(a, a.world, '01')
  assert.equal(s.orbsOf, a.orbsSeen)
  assert.equal(s.orbPct, Math.floor((100 * a.orbCount) / a.orbsSeen))
  // the summary's % is the very number the world-01 "collect 90 %" challenge measures
  const ch = evaluateChallenge('01', { completed: true, orbs: a.orbCount, seen: a.orbsSeen, tally: a.tally })
  assert.equal(ch.value, Math.min(90, s.orbPct))
  assert.equal(s.distance, Math.floor(a.dist)); assert.equal(s.distancePct, 100); assert.equal(s.stars, a.stars)
  assert.deepEqual([s.goals.two, s.goals.three, s.goals.challenge], [50, 75, 90])
})

test('a crash summary counts the orbs she reached, not the ones still ahead, and shows how far is left', () => {
  const sim = createSim(5, themeFor('01')); startRun(sim, 5) // nobody steers: she hits the first wall
  for (let i = 0; i < 120 * 60 && sim.phase === 'running'; i++) update(sim, STEP)
  assert.equal(sim.phase, 'gameover')
  const s = runSummary(sim, sim.world, '01')
  assert.equal(s.done, false); assert.equal(s.stars, 0)
  assert.equal(s.toGo, Math.ceil(1500 - sim.dist)); assert.ok(s.distancePct < 100)
  const t = orbTally(sim)
  assert.equal(s.orbsOf, t.reached); assert.ok(t.reached <= t.spawned)
  assert.ok(s.orbPct >= 0 && s.orbPct <= 100)
})

test('only worlds with a percentage challenge show a challenge goal on the orb bar', () => {
  const sim = play(3, '02', 400)
  assert.equal(runSummary(sim, sim.world, '02').goals.challenge, null)
})

test('follow-up missions: hidden until the one before is claimed, then they appear, and "claim all" pays everything ready', () => {
  let l = emptyLocker()
  assert.ok(!describeMissions(l).some((m) => m.id === 'orbs-run-50'))
  l = applyRun(l, run({ orbs: 60, shieldBlocks: 1 })).locker // 'orbs-run-50' is done in advance but not visible, so not claimable
  assert.equal(claimable(l), 2) // orbs-run-25 and shield-1
  assert.equal(claimMission(l, 'orbs-run-50'), l)
  const r = claimAll(l)
  assert.equal(r.stars, 10 + 10 + 20) // both ready ones, then the follow-up that was already done (appeared after the first claim)
  assert.ok(describeMissions(r.locker).find((m) => m.id === 'orbs-run-50').claimed)
  assert.equal(claimable(r.locker), 0); assert.equal(claimableStars(r.locker), 0)
  assert.equal(claimAll(r.locker).stars, 0) // nothing twice
  assert.equal(MISSIONS.filter((m) => m.after).every((m) => MISSIONS.some((p) => p.id === m.after)), true)
})

test('the Locker never offers a purchase it cannot make: no "Buy ✦0", locked outfits say what they need, dear items say how many more stars', () => {
  const p = emptyProgress()
  const items = describeCosmetics({ ...emptyLocker(), stars: 0 }, 'frost', p)
  for (const c of items) { if (c.state === 'buy') assert.ok(c.costStars > 0, c.id) }
  const ember = items.find((c) => c.id === 'outfit-ember'); assert.equal(ember.state, 'earn'); assert.match(ember.hint, /6★ \(you have 0\)/)
  const rose = items.find((c) => c.id === 'trail-rose'); assert.equal(rose.state, 'poor'); assert.equal(rose.hint, '50 more ✦')
  assert.equal(items.find((c) => c.id === 'outfit-frost').state, 'equipped')
  assert.equal(items.find((c) => c.id === 'trail-none').state, 'equipped')
  const rich = describeCosmetics({ ...emptyLocker(), stars: 60 }, 'frost', p)
  assert.equal(rich.find((c) => c.id === 'trail-rose').state, 'buy')
  assert.equal(rich.find((c) => c.id === 'outfit-ember').state, 'earn') // ✦ never buy a ★-outfit
  const owned = describeCosmetics({ ...emptyLocker(), owned: ['outfit-orchid'] }, 'orchid', p)
  assert.equal(owned.find((c) => c.id === 'outfit-orchid').state, 'equipped')
})

test('world moods: every world has its own tagline, scenery tint and snow, and the mood changes nothing in the simulation', () => {
  assert.equal(worldIds.length, 7)
  const tags = worldIds.map((id) => themeFor(id).mood.tagline); assert.equal(new Set(tags).size, 7)
  const tints = worldIds.slice(1).map((id) => themeFor(id).mood.tint.color); assert.equal(new Set(tints).size, 6)
  for (const id of worldIds) {
    const m = themeFor(id).mood
    assert.ok(m.tint.amount >= 0 && m.tint.amount <= 0.5)
    for (const k of ['fall', 'drift', 'size', 'density']) assert.ok(m.snow[k] > 0.5 && m.snow[k] < 1.6, `${id} ${k}`)
    if (m.motes) assert.ok(['drift', 'rise', 'twinkle'].includes(m.motes.kind) && m.motes.rate <= 8)
  }
  const sig = (theme) => { const s = createSim(9, theme); startRun(s, 9); for (let i = 0; i < 2400; i++) update(s, STEP); return JSON.stringify(s.obstacles.filter((o) => o.active).map((o) => [o.kind, o.lane, Math.round(o.dist)])) + s.orbsSeen }
  for (const id of ['01', '03', '05', '07']) { const t = themeFor(id); assert.equal(sig(t), sig({ ...t, mood: undefined }), id) }
})

test('high contrast: a strong amber look, bolder than the normal one at every time of day, following the evening light', () => {
  const normal = obstacleLook(false, 0.5)
  assert.deepEqual(obstacleLook(false, 0), obstacleLook(false, 1)) // the normal look does not depend on the time of day
  for (const n of [0, 0.5, 1]) {
    const hc = obstacleLook(true, n)
    assert.ok(hc.glow > normal.glow); assert.ok(hc.body < normal.body); assert.ok(hc.footprint > 1)
  }
  assert.ok(obstacleLook(true, 1).glow > obstacleLook(true, 0).glow) // more glow as the light goes
  assert.ok(luminance(obstacleLook(true, 0).emissive) > 0.35) // the amber itself is bright
  assert.notEqual(obstacleLook(true, 0).emissive, normal.emissive)
})
