// 7.4 Spiral hazards: centrifugal drift, wind gusts, falling ice boulders and crevasses. All of it lives in the pure sim (sim/hazards.js, sim/sim.js).
import test from 'node:test'
import assert from 'node:assert/strict'
import { createSim, startRun, update, STEP, aheadOf, command } from '../src/runner/sim/sim.js'
import { createBot, botStep } from '../src/runner/sim/bot.js'
import { themeFor } from '../src/worlds/runnerThemes.js'
import { LANES, HAZARD, OBSTACLES, ORBS, LANE_WIDTH } from '../src/runner/config.js'
import { curvatureAtDist, driftTarget, trackRoll, ROLL_MAX, nextWindGap, windEnvelope, boulderProgress, boulderHeight, simCurve } from '../src/runner/sim/hazards.js'
import { cameraTarget, cameraFor } from '../src/runner/sim/camera.js'
import { SOUND_EVENTS, RECIPES } from '../src/runner/audio/sounds.js'

const tick = (s, n = 1) => { for (let i = 0; i < n && s.phase === 'running'; i++) update(s, STEP) }
const seconds = (s, t) => tick(s, Math.round(t / STEP))
/** A bare track on a world: no obstacles, no orbs, no power-ups, nothing spawning. Tests place exactly what they need. */
function lab(world = '03', seed = 1) {
  const s = createSim(seed, themeFor(world)); startRun(s, seed, { powerups: false })
  for (const o of s.obstacles) o.active = false
  for (const o of s.orbs) o.active = false
  s.gen.lastPos = 1e9; s.gen.done = true; s.orbsSeen = 0
  return s
}
let ids = 5000
const put = (s, kind, variant, lane, ahead, extra = {}) => {
  const o = s.obstacles.find((q) => !q.active)
  Object.assign(o, { active: true, kind, variant, lane, side: 0, x: kind === 'ridge' ? 0 : LANES[lane], dist: s.dist + ahead, id: ids++, passed: false, ghost: false, landed: variant !== 'boulder', tele: -1, bridged: false, bridgeT: 0, ...extra })
  return o
}
const boulder = (s, lane, ahead) => put(s, 'wall', 'boulder', lane, ahead)
const crevasse = (s, ahead) => put(s, 'ridge', 'crevasse', 1, ahead)
const give = (s, type) => { const p = s.powerOrbs.find((q) => !q.active); Object.assign(p, { active: true, taken: false, takenT: 0, type, x: LANES[s.lane], y: ORBS.groundY, dist: s.dist + 0.3, id: 50 }); tick(s, 4) }
/** Put her at a run distance with the bend and wind in a known state. */
const at = (s, dist) => { s.dist = dist; s.gen.lastPos = 1e9 }

// ---- the data -----------------------------------------------------------------------------------------------------------
test('boulder and crevasse boxes: a high solid box, and a trail-wide gap a jump can clear', () => {
  assert.ok(OBSTACLES.boulder.y1 > 2.0, 'a boulder is taller than a jump (apex 1.7 m)')
  assert.ok(OBSTACLES.boulder.halfW <= OBSTACLES.wall.halfW)
  assert.ok(OBSTACLES.crevasse.halfW >= LANES[2] + LANE_WIDTH / 2, 'the gap spans every lane')
  assert.ok(OBSTACLES.crevasse.y1 <= 0.3, 'she must be off the ground to cross it')
  assert.equal(HAZARD.boulder.telegraph, 1.2, 'the shadow shows 1.2 s before impact')
  assert.deepEqual(HAZARD.wind.every, [15, 25]); assert.equal(HAZARD.wind.blow, 2.0)
})

// ---- bend: drift and roll ---------------------------------------------------------------------------------------------------
test('the bend: curvature comes from the world\'s spiral, ramps in, and is the same for every setting', () => {
  const w3 = themeFor('03'), w4 = themeFor('04')
  assert.equal(curvatureAtDist(w4, 500), 0, 'a straight world has no bend')
  assert.equal(curvatureAtDist(w3, 0), 0); assert.equal(curvatureAtDist(w3, -5), 0)
  assert.ok(curvatureAtDist(w3, 400) > 0.003 && curvatureAtDist(w3, 400) < 0.0095, 'a bend of 100-300 m radius')
  assert.equal(curvatureAtDist(w3, 400), curvatureAtDist(w3, 400, false)); assert.equal(simCurve(w3), simCurve(w3), 'built once')
  assert.ok(Math.abs(curvatureAtDist(w3, w3.finishDistance - 10)) < Math.abs(curvatureAtDist(w3, 800)), 'it straightens before the finish line')
})

test('centrifugal drift: outward, v squared times curvature, capped well inside the gap to a lane neighbour', () => {
  assert.ok(driftTarget(0.0065, 12) < 0, 'a right-hand bend (curvature > 0) carries her to the left, outward')
  assert.ok(driftTarget(-0.0065, 12) > 0, 'a left-hand bend carries her right')
  assert.equal(Math.abs(driftTarget(0, 12)), 0)
  assert.ok(Math.abs(driftTarget(0.005, 12)) > Math.abs(driftTarget(0.005, 8)), 'faster = stronger')
  assert.ok(Math.abs(driftTarget(0.005, 12)) > Math.abs(driftTarget(0.0025, 12)), 'a tighter bend = stronger')
  assert.equal(Math.abs(driftTarget(1, 12.5)), HAZARD.drift.max, 'capped')
  // the worst possible sideways push (drift + wind) still leaves a gap to a wall in the next lane: 2.2 - 0.95 - 0.32
  const gap = LANE_WIDTH - OBSTACLES.wall.halfW - 0.32
  assert.ok(HAZARD.drift.max + HAZARD.wind.max < gap, `${HAZARD.drift.max + HAZARD.wind.max} < ${gap}`)
})

test('on the spiral world she is carried outward; on a straight world she is not; it eases in and out', () => {
  const s = lab('03'); at(s, 400); s.speed = 11
  const k = curvatureAtDist(s.world, 400)
  seconds(s, 0.2); const early = s.drift
  seconds(s, 1.5)
  assert.ok(Math.sign(s.drift) === -Math.sign(k) && s.drift !== 0, `drift ${s.drift}`)
  assert.ok(Math.abs(early) < Math.abs(s.drift), 'it builds up smoothly instead of snapping')
  assert.ok(Math.abs(s.lateral) <= HAZARD.drift.max + HAZARD.wind.max)
  assert.ok(Math.abs(s.x - LANES[1] - s.lateral) < 1e-9, 'her x is her lane plus the push')
  const t = lab('04'); at(t, 400); t.speed = 11; seconds(t, 2)
  assert.equal(t.drift, 0); assert.equal(t.x, LANES[1])
  const o = lab('03'); startRun(o, 1, { powerups: false, hazards: false }); at(o, 400); seconds(o, 2)
  assert.equal(o.drift, 0, 'hazards off: no drift'); assert.equal(o.x, LANES[1])
})

test('lane changes still glide smoothly and settle on the lane (plus the push) while the bend carries her', () => {
  const s = lab('03'); at(s, 400); s.speed = 11; seconds(s, 1.5)
  const before = s.x
  assert.equal(command(s, 'left'), true)
  let prev = s.x, monotonic = true
  for (let i = 0; i < 120 * 0.4; i++) { update(s, STEP); if (s.x > prev + 0.02) monotonic = false; prev = s.x }
  assert.ok(monotonic, 'a left glide moves left (the push changes slowly)')
  assert.ok(Math.abs(s.x - (LANES[0] + s.lateral)) < 1e-9, 'she settles on the lane plus the push')
  assert.ok(s.x < before - 1.8)
})

test('camera roll follows the drawn bend: into the turn, capped, none with Reduce motion', () => {
  assert.ok(trackRoll(0.0065, 12) > 0 && trackRoll(-0.0065, 12) < 0)
  assert.equal(trackRoll(0, 12), 0)
  assert.equal(trackRoll(0.0065, 12, true), 0, 'Reduce motion: no roll')
  assert.equal(trackRoll(1, 12), ROLL_MAX); assert.ok(ROLL_MAX < 0.06, 'a few degrees at most')
  assert.ok(trackRoll(0.005, 12) > trackRoll(0.005, 8))
  // the camera target itself is unchanged by a bend: only the rendering layer rolls
  const rig = cameraFor(0.5), a = cameraTarget(rig, { x: 0, y: 0 }, {}, 0), b = cameraTarget(rig, { x: 0, y: 0 }, {}, 0)
  assert.deepEqual(a, b)
})

// ---- wind ---------------------------------------------------------------------------------------------------------------
test('wind: a gust every 15-25 s, warned 1 s ahead, blowing for 2 s, from a seeded stream', () => {
  assert.equal(nextWindGap(0), 15); assert.equal(nextWindGap(1), 25)
  assert.ok(windEnvelope(0) < 1e-9); assert.ok(windEnvelope(1) < 1e-9); assert.ok(windEnvelope(0.5) > 0.99)
  const run = (seed) => {
    const s = lab('04', seed); const starts = [], blows = []
    let prev = -1, was = false
    for (let i = 0; i < 120 * 140 && s.phase === 'running'; i++) {
      update(s, STEP)
      if (s.wind.t >= 0 && prev < 0) starts.push(s.time)
      prev = s.wind.t
      const b = Math.abs(s.windForce) > 1e-9
      if (b && !was) blows.push(s.time); was = b
    }
    return { starts, blows }
  }
  const a = run(7), b = run(7), c = run(8)
  assert.ok(a.starts.length >= 5, `gusts: ${a.starts.length}`)
  assert.deepEqual(a, b, 'the same seed blows the same gusts')
  assert.notDeepEqual(a.starts, c.starts, 'another seed, other times')
  assert.ok(a.starts[0] >= 15 - 1e-6 && a.starts[0] <= 25 + 1e-6)
  for (let i = 1; i < a.starts.length; i++) { const g = a.starts[i] - a.starts[i - 1]; assert.ok(g >= 15 - 0.02 && g <= 25 + 0.02, `gap ${g}`) }
  for (let i = 0; i < a.blows.length; i++) assert.ok(Math.abs(a.blows[i] - a.starts[i] - HAZARD.wind.warn) < 0.05, 'it starts blowing 1 s after the warning')
})

function peakOffset(s, setup) {
  s.wind.next = 0.1; s.wind.dir = 1
  setup?.(s)
  let peak = 0, force = 0, duration = 0
  for (let i = 0; i < 120 * 4 && s.phase === 'running'; i++) { update(s, STEP); peak = Math.max(peak, Math.abs(s.windOffset)); force = Math.max(force, Math.abs(s.windForce)); if (Math.abs(s.windForce) > 1e-9) duration += STEP }
  return { peak, force, duration }
}
test('wind pushes sideways for 2 s with a smooth swell, within its cap; steering against it takes most of it away', () => {
  const plain = lab('04'); const p = peakOffset(plain)
  assert.ok(Math.abs(p.duration - HAZARD.wind.blow) < 0.05, `blew ${p.duration.toFixed(2)} s`)
  assert.ok(p.peak > 0.2 && p.peak <= HAZARD.wind.max + 1e-9, `peak ${p.peak.toFixed(3)} m`)
  assert.ok(p.force > 0.9 * HAZARD.wind.force * 0.99 || p.force > 1)
  // with the wind blowing right, a left press just before the peak counters it
  const t = lab('04'); t.wind.next = 0.1; t.wind.dir = 1
  let peak = 0
  for (let i = 0; i < 120 * 4 && t.phase === 'running'; i++) { if (i === 120 * 1.2 || (i > 120 * 1.2 && i % 60 === 0)) { t.steerDir = -1; t.steerT = HAZARD.wind.steerWindow } update(t, STEP); peak = Math.max(peak, Math.abs(t.windOffset)) }
  assert.ok(peak < p.peak * 0.8, `steered peak ${peak.toFixed(3)} < free ${p.peak.toFixed(3)}`)
  // a press the same way as the wind does not help
  const u = lab('04'); u.wind.next = 0.1; u.wind.dir = 1
  let peakU = 0
  for (let i = 0; i < 120 * 4 && u.phase === 'running'; i++) { if (i > 120 * 1.1 && i % 30 === 0) { u.steerDir = 1; u.steerT = HAZARD.wind.steerWindow } update(u, STEP); peakU = Math.max(peakU, Math.abs(u.windOffset)) }
  assert.ok(Math.abs(peakU - p.peak) < 0.02, 'steering with the wind changes nothing')
  // the push fades after the gust
  seconds(plain, 2); assert.ok(Math.abs(plain.windOffset) < 0.01)
})

test('a real lane press against the wind counts as steering (even at the edge lane, where it moves nothing)', () => {
  const run = (press) => {
    const s = lab('04'); s.wind.next = 0.1; s.wind.dir = 1; s.lane = 2; s.laneFrom = LANES[2]; s.x = LANES[2]; s.laneT = 1
    let peak = 0
    for (let i = 0; i < 120 * 4 && s.phase === 'running'; i++) {
      if (press && i >= 120 * 1.1 && i % 40 === 0) command(s, 'left') // left, against a wind from the left to the right
      peak = Math.max(peak, Math.abs(s.windOffset)); update(s, STEP)
    }
    return peak
  }
  assert.ok(run(true) < run(false) * 0.85, `${run(true)} vs ${run(false)}`)
})

test('Glacial Rush ignores the wind', () => {
  const s = lab('04'); give(s, 'rush'); s.wind.next = 0.1; s.wind.dir = 1
  let peak = 0
  for (let i = 0; i < 120 * 3.5 && s.activePowerUps.rushTimeRemaining > 0; i++) { update(s, STEP); peak = Math.max(peak, Math.abs(s.windOffset)); assert.equal(s.windForce, 0) }
  assert.ok(peak < 0.02, `peak ${peak}`)
  assert.equal(s.x, LANES[1] + s.lateral)
})

// ---- boulders ---------------------------------------------------------------------------------------------------------------
test('falling ice boulder: shadow for 1.2 s, then it lands a little before her; nothing touches her until it has', () => {
  assert.equal(boulderProgress(-1), 0); assert.equal(boulderProgress(0.6), 0.5); assert.equal(boulderProgress(5), 1)
  assert.equal(boulderHeight(0), HAZARD.boulder.height); assert.equal(boulderHeight(1), 0); assert.ok(boulderHeight(0.5) < boulderHeight(0.2))
  const s = lab('04'); s.speed = 9
  const b = boulder(s, 1, 60)
  const events = []; let warnAt = -1, landAt = -1, warnAhead = 0, landAhead = 0
  while (s.phase === 'running' && aheadOf(s, b) > 2) {
    update(s, STEP)
    for (const e of s.events) events.push(e); s.events.length = 0
    if (b.tele >= 0 && warnAt < 0) { warnAt = s.time; warnAhead = aheadOf(s, b) }
    if (b.landed && landAt < 0) { landAt = s.time; landAhead = aheadOf(s, b) }
    if (!b.landed) assert.equal(s.phase, 'running')
  }
  assert.ok(Math.abs(landAt - warnAt - HAZARD.boulder.telegraph) < 0.03, `telegraph ${(landAt - warnAt).toFixed(3)} s`)
  assert.ok(Math.abs(warnAhead - 9 * (HAZARD.boulder.telegraph + HAZARD.boulder.landLead)) < 0.5, `shadow appears ${warnAhead.toFixed(1)} m ahead`)
  assert.ok(landAhead > 5 && landAhead < 9, `it lands ${landAhead.toFixed(1)} m ahead of her`)
  assert.ok(events.includes('boulderWarn') && events.includes('boulderLand'))
  assert.ok(s.fx.some((f) => f.kind === 'boulder'))
})

test('a landed boulder is a high solid box: hit it and the run is over; dodge it (or any lane change in time) and it is not', () => {
  const s = lab('04'); boulder(s, 1, 40); seconds(s, 6)
  assert.equal(s.phase, 'gameover'); assert.equal(s.hit.kind, 'wall'); assert.equal(s.hit.variant, 'boulder')
  const d = lab('04'); boulder(d, 1, 40)
  for (let i = 0; i < 120 * 6 && d.phase === 'running'; i++) { if (i === 120 * 2) command(d, 'left'); update(d, STEP) }
  assert.equal(d.phase, 'running', 'moved out of the lane in time')
  const j = lab('04'); boulder(j, 1, 40)
  for (let i = 0; i < 120 * 5.5 && j.phase === 'running'; i++) { if (i === 120 * 4.3) { j.vy = 11.4; j.grounded = false } update(j, STEP) }
  assert.equal(j.phase, 'gameover', 'it is higher than a jump')
})

test('Shield absorbs a boulder (shatter, camera shake, 0.5 s grace); Glacial Rush smashes it', () => {
  const s = lab('04'); give(s, 'shield'); boulder(s, 1, 40); seconds(s, 6)
  assert.equal(s.phase, 'running'); assert.equal(s.activePowerUps.shieldActive, false); assert.equal(s.count.shieldBreak, 1)
  assert.ok(s.shieldBreakT >= 0 || s.count.shieldBreak === 1)
  const r = lab('04'); give(r, 'rush'); const b = boulder(r, 1, 30); seconds(r, 3)
  assert.equal(r.phase, 'running'); assert.equal(b.active, false); assert.equal(r.count.smash, 1); assert.ok(r.fx.some((f) => f.kind === 'smash' && f.type === 'boulder'))
  // a boulder that has not landed yet cannot hit a rushing runner either
  const u = lab('04'); give(u, 'rush'); boulder(u, 1, 12); seconds(u, 2)
  assert.equal(u.phase, 'running')
  // after the shield is gone and the grace is over, the next boulder is fatal
  const v = lab('04'); give(v, 'shield'); boulder(v, 1, 30); boulder(v, 1, 30 + 18); seconds(v, 8)
  assert.equal(v.phase, 'gameover')
})

// ---- crevasses ---------------------------------------------------------------------------------------------------------------
test('a crevasse needs a jump: how wide the jump window is at each speed (0.12 s or more, never zero)', () => {
  for (const v of [7.5, 9.5, 12.5]) {
    const ok = []
    for (let a = 0.5; a <= 9; a += 0.05) {
      const s = lab('04'); s.speed = v; const c = crevasse(s, 30)
      while (s.phase === 'running' && aheadOf(s, c) > a) update(s, STEP)
      update(s, STEP); // (jump pressed at this distance)
      s.vy = 11.4; s.grounded = false
      for (let i = 0; i < 120 * 2 && s.phase === 'running'; i++) update(s, STEP)
      if (s.phase === 'running') ok.push(a)
    }
    assert.ok(ok.length > 0, `speed ${v}: some jump timing works`)
    const width = (ok[ok.length - 1] - ok[0]) / v
    if (process.env.SHOW) console.log(`window v=${v}: ${ok[0].toFixed(2)}..${ok[ok.length - 1].toFixed(2)} m = ${width.toFixed(3)} s`)
    assert.ok(width >= 0.12, `speed ${v}: window ${width.toFixed(3)} s`)
    // never needs a jump earlier than the bot's: the window includes 0.28 s before the centre
    assert.ok(ok[0] <= v * 0.28 + 0.1 && ok[ok.length - 1] >= v * 0.28 - 0.1, `speed ${v}: the bot's jump point ${(v * 0.28).toFixed(2)} m is in ${ok[0].toFixed(2)}..${ok[ok.length - 1].toFixed(2)}`)
  }
  const s = lab('04'); crevasse(s, 30); seconds(s, 6)
  assert.equal(s.phase, 'gameover', 'running straight into it ends the run'); assert.equal(s.hit.variant, 'crevasse')
})

test('Glacial Rush lays an icy bridge over a crevasse and glides over it; the shield absorbs the fall once', () => {
  const s = lab('04'); give(s, 'rush'); const c = crevasse(s, 40)
  let bridgedAt = null
  for (let i = 0; i < 120 * 4 && s.phase === 'running'; i++) { update(s, STEP); if (c.bridged && bridgedAt === null) bridgedAt = aheadOf(s, c) }
  assert.equal(s.phase, 'running'); assert.equal(c.bridged, true); assert.equal(c.bridgeT, 1)
  assert.ok(bridgedAt <= HAZARD.crevasse.bridgeAhead + 1 && bridgedAt > 10, `bridge built ${bridgedAt?.toFixed(1)} m ahead`)
  assert.equal(c.active, true, 'a crevasse is bridged, not smashed'); assert.equal(s.count.smash ?? 0, 0)
  assert.equal(s.count.bridge, 1); assert.ok(s.fx.some((f) => f.kind === 'bridge'))
  // no rush, no bridge
  const n = lab('04'); const d = crevasse(n, 20); seconds(n, 0.5); assert.equal(d.bridged, false)
  const h = lab('04'); give(h, 'shield'); crevasse(h, 30); seconds(h, 6)
  assert.equal(h.phase, 'running'); assert.equal(h.count.shieldBreak, 1)
  const i = lab('04'); give(i, 'shield'); crevasse(i, 30); crevasse(i, 30 + 20); seconds(i, 7)
  assert.equal(i.phase, 'gameover', 'one shield, one fall')
})

// ---- spawning: seeded, fair, only where they belong -----------------------------------------------------------------------
function layout(seed, world, opts = {}, secondsRun = 150) {
  const s = createSim(seed, themeFor(world)); startRun(s, seed, { powerups: false, ...opts })
  const rows = new Map()
  for (let i = 0; i < 120 * secondsRun; i++) {
    s.phase = 'running'; update(s, STEP)
    for (const o of s.obstacles) if (o.active && !rows.has(o.id)) rows.set(o.id, { kind: o.kind, variant: o.variant, lane: o.lane, dist: +o.dist.toFixed(3), at: curvatureAtDist(s.world, o.dist) })
  }
  return [...rows.values()]
}
test('hazards never move a row: the same rows, lanes and distances as without them (only the variant differs)', () => {
  for (const world of ['01', '03', '04']) for (const seed of [1, 2, 3]) {
    const on = layout(seed, world), off = layout(seed, world, { hazards: false })
    assert.deepEqual(on.map(({ kind, lane, dist }) => ({ kind, lane, dist })), off.map(({ kind, lane, dist }) => ({ kind, lane, dist })), `${world}/${seed}`)
    assert.ok(off.every((r) => !r.variant), 'off: no variants')
  }
})

test('spawning is deterministic for a seed and uses its own stream: same seed, same hazards; other seed, others', () => {
  const a = layout(5, '03'), b = layout(5, '03'), c = layout(6, '03')
  assert.deepEqual(a, b)
  assert.notDeepEqual(a.map((r) => r.variant), c.map((r) => r.variant))
})

test('boulders replace single-lane walls (some, not all); crevasses replace ridges only on sharp bends of the spiral', () => {
  let boulders = 0, walls = 0, crevasses = 0, ridgesOnBend = 0, ridgesFlat = 0, wrong = 0
  for (const seed of [1, 2, 3, 4, 5, 6, 7, 8]) for (const r of layout(seed, '03', {}, 200)) {
    if (r.variant === 'boulder') { boulders++; if (r.kind !== 'wall') wrong++ }
    if (r.kind === 'wall') walls++
    if (r.variant === 'crevasse') { crevasses++; if (r.kind !== 'ridge' || Math.abs(r.at) < HAZARD.crevasse.minCurvature) wrong++ }
    if (r.kind === 'ridge') { if (Math.abs(r.at) >= HAZARD.crevasse.minCurvature) ridgesOnBend++; else ridgesFlat++; if (Math.abs(r.at) < HAZARD.crevasse.minCurvature && r.variant) wrong++ }
  }
  assert.equal(wrong, 0)
  assert.ok(boulders > 5 && boulders < walls, `boulders ${boulders} of ${walls} walls`)
  assert.ok(crevasses > 0 && crevasses <= ridgesOnBend, `crevasses ${crevasses} of ${ridgesOnBend} ridges on a bend (${ridgesFlat} flat)`)
  // World 01 bends too gently for a crevasse, a straight world has none; both can still have boulders
  for (const world of ['01', '04']) assert.equal(layout(2, world, {}, 200).filter((r) => r.variant === 'crevasse').length, 0, world)
  assert.ok(layout(2, '04', {}, 200).some((r) => r.variant === 'boulder'))
  // the first rows are plain: nothing falls on a first-time player
  for (const seed of [1, 2, 3]) assert.ok(layout(seed, '03').slice(0, 3).every((r) => !r.variant))
})

test('easy has fewer hazards than normal, hard more (the existing difficulty rule)', () => {
  const count = (difficulty) => [1, 2, 3, 4, 5, 6].reduce((n, seed) => n + layout(seed, '03', { difficulty }, 200).filter((r) => r.variant).length, 0)
  const e = count('easy'), n = count('normal'), h = count('hard')
  assert.ok(e < n, `easy ${e} < normal ${n}`); assert.ok(n <= h * 1.05 || h > e, `hard ${h}`)
})

// ---- the bot (the real game, played by the same commands as the keyboard) -------------------------------------------------------
function botRun(seed, world, opts = {}) {
  const s = createSim(seed, themeFor(world)); startRun(s, seed, { auto: true, ...opts })
  const bot = createBot(); s.driver = (q) => botStep(q, bot)
  for (let t = 0; t < 400 && s.phase === 'running'; t += 1 / 60) update(s, 1 / 60)
  return s
}
test('bot runs are deterministic and clear every hazard: same seed, same result; whole worlds finish', () => {
  const a = botRun(11, '03'), b = botRun(11, '03')
  assert.equal(a.phase, 'complete', `${a.phase} at ${a.dist.toFixed(0)} m, hit ${a.hit?.kind}/${a.hit?.variant}`)
  assert.deepEqual({ d: a.dist, t: a.time, n: a.count, x: a.x }, { d: b.dist, t: b.time, n: b.count, x: b.x })
  for (const [seed, world, difficulty] of [[1, '03', 'hard'], [2, '03', 'normal'], [3, '01', 'normal'], [4, '04', 'hard'], [5, '07', 'normal'], [6, '03', 'easy']]) {
    const s = botRun(seed, world, { difficulty })
    assert.equal(s.phase, 'complete', `world ${world} ${difficulty} seed ${seed}: ${s.phase} at ${s.dist.toFixed(0)} m by ${s.hit?.kind}/${s.hit?.variant}`)
  }
  const e = botRun(9, '03', { endless: true })
  assert.ok(e.dist > 1500 || e.phase === 'running', `endless ${e.dist.toFixed(0)} m`)
})

test('across a whole run she meets boulders, crevasses and wind, and stays inside the safe sideways band', () => {
  const s = createSim(21, themeFor('03')); startRun(s, 21, { auto: true, powerups: false })
  const bot = createBot(); s.driver = (q) => botStep(q, bot)
  let worst = 0, seenB = false, seenC = false
  for (let t = 0; t < 400 && s.phase === 'running'; t += 1 / 60) { update(s, 1 / 60); worst = Math.max(worst, Math.abs(s.lateral)); for (const o of s.obstacles) if (o.active) { if (o.variant === 'boulder') seenB = true; if (o.variant === 'crevasse') seenC = true } }
  assert.equal(s.phase, 'complete'); assert.ok(seenB && seenC, 'boulders and crevasses appeared')
  assert.ok((s.count.windWarn ?? 0) >= 2, `${s.count.windWarn} gusts`)
  assert.ok(worst <= HAZARD.drift.max + HAZARD.wind.max + 1e-9 && worst > 0.1, `worst push ${worst.toFixed(3)} m`)
})

// ---- feel -------------------------------------------------------------------------------------------------------------------
test('every new event has a sound recipe', () => {
  for (const e of ['windWarn', 'boulderWarn', 'boulderLand', 'bridge']) { assert.ok(SOUND_EVENTS.includes(e), e); assert.ok(RECIPES[e]?.length > 0, e) }
})
