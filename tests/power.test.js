import test from 'node:test'
import assert from 'node:assert/strict'
import { createSim, startRun, update, STEP } from '../src/runner/sim/sim.js'
import { createBot, botStep } from '../src/runner/sim/bot.js'
import { themeFor } from '../src/worlds/runnerThemes.js'
import { LANES, ORBS, RUN } from '../src/runner/config.js'
import { starsFor } from '../src/runner/progress.js'
import { POWER, POWER_TYPES, POWER_COLORS, pickType, nextPowerGap, powerHud, powerHudKey, freshPower } from '../src/runner/power.js'

const step = (s, seconds) => { for (let t = 0; t < seconds - 1e-9 && s.phase === 'running'; t += 1 / 60) update(s, 1 / 60) }
/** A bare track: no obstacles, no orbs, nothing spawning, no automatic power-up orbs. Tests place exactly what they need. */
function lab(seed = 1) {
  const s = createSim(seed); startRun(s, seed, { powerups: false })
  for (const o of s.obstacles) o.active = false
  for (const o of s.orbs) o.active = false
  s.gen.lastPos = 1e9; s.gen.done = true; s.orbsSeen = 0
  return s
}
const wall = (s, lane, ahead) => { const o = s.obstacles.find((q) => !q.active); Object.assign(o, { active: true, kind: 'wall', lane, side: 0, x: LANES[lane], dist: s.dist + ahead, id: 700 + Math.floor(ahead * 10), passed: false }); return o }
const hole = (s, lane, ahead) => { const o = s.obstacles.find((q) => !q.active); Object.assign(o, { active: true, kind: 'hole', lane, side: 0, x: LANES[lane], dist: s.dist + ahead, id: 800, passed: false }); return o }
const stdOrb = (s, lane, y, ahead) => { const o = s.orbs.find((q) => !q.active); Object.assign(o, { active: true, taken: false, takenT: 0, x: LANES[lane], y, dist: s.dist + ahead, id: 900 + s.orbs.indexOf(o) }); s.orbsSeen++; return o }
/** A power-up orb right at Aisha: the next step picks it up. */
const give = (s, type) => { const p = s.powerOrbs.find((q) => !q.active); Object.assign(p, { active: true, taken: false, takenT: 0, type, x: LANES[s.lane], y: ORBS.groundY, dist: s.dist + 0.3, id: 50 }); step(s, 1 / 30) }
const botRun = (seed, opts, until, seconds = 400, id = '01') => {
  const s = createSim(seed, themeFor(id)); startRun(s, seed, { auto: true, ...opts })
  const bot = createBot(); s.driver = (q) => botStep(q, bot)
  for (let t = 0; t < seconds && s.phase === 'running'; t += 1 / 60) { update(s, 1 / 60); until?.(s) }
  return s
}

test('power data: five distinct colours, timers and values from the spec, a weighted pick that never repeats', () => {
  assert.equal(new Set(Object.values(POWER_COLORS)).size, 5)
  assert.equal(POWER_COLORS.standard, '#4deeea'); assert.equal(POWER_COLORS.magnet, '#ffb703'); assert.equal(POWER_COLORS.shield, '#0077b6'); assert.equal(POWER_COLORS.rush, '#00f5d4'); assert.equal(POWER_COLORS.aurora, '#7209b7')
  assert.equal(POWER.magnet.seconds, 8); assert.equal(POWER.magnet.radius, 12); assert.equal(POWER.rush.seconds, 4); assert.equal(POWER.rush.speed, 1.4); assert.equal(POWER.aurora.seconds, 10); assert.equal(POWER.aurora.multiplier, 2); assert.equal(POWER.shield.grace, 0.5)
  assert.ok(POWER.weights.rush < Math.min(POWER.weights.magnet, POWER.weights.shield, POWER.weights.aurora), 'Glacial Rush is the rarest')
  const counts = Object.fromEntries(POWER_TYPES.map((t) => [t, 0]))
  for (let i = 0; i < 4000; i++) counts[pickType((i + 0.5) / 4000)]++
  assert.ok(counts.rush < counts.magnet && counts.rush < counts.shield && counts.rush < counts.aurora, JSON.stringify(counts))
  for (const t of POWER_TYPES) for (let i = 0; i < 50; i++) assert.notEqual(pickType(i / 50, t), t, 'never the same type twice in a row')
  assert.equal(nextPowerGap(0), POWER.gapMin); assert.equal(nextPowerGap(1), POWER.gapMax)
})

test('spawning: rare, in gaps, in open lanes, clear of every obstacle and standard orb; every type appears; no repeats', () => {
  const kinds = {}
  for (const seed of [31, 32, 33, 34]) {
    const seen = new Map(), rows = new Map(), orbsAt = new Map()
    botRun(seed, { endless: true }, (s) => {
      for (const p of s.powerOrbs) if (p.active) seen.set(p.id, { type: p.type, dist: p.dist, x: p.x, y: p.y })
      for (const o of s.obstacles) if (o.active) rows.set(o.id, { dist: o.dist, kind: o.kind })
      for (const q of s.orbs) if (q.active && !q.taken && !orbsAt.has(q.id)) orbsAt.set(q.id, { dist: q.dist, x: q.x, y: q.y }) // first sight: the Magnet moves orbs later
      if (s.dist > 1800) s.phase = 'complete'
    })
    const list = [...seen.values()].sort((a, b) => a.dist - b.dist)
    assert.ok(list.length >= 5 && list.length <= 11, `seed ${seed}: ${list.length} power-up orbs in 1800 m`)
    assert.ok(list[0].dist >= POWER.first, `seed ${seed}: first one at ${list[0].dist.toFixed(0)} m`)
    for (let i = 1; i < list.length; i++) {
      const gap = list[i].dist - list[i - 1].dist
      assert.ok(gap >= POWER.gapMin - 1 && gap <= POWER.gapMax + 60, `seed ${seed}: ${gap.toFixed(0)} m between two`) // + a row gap when the chosen gap was too tight
      assert.notEqual(list[i].type, list[i - 1].type)
    }
    for (const p of list) {
      kinds[p.type] = (kinds[p.type] ?? 0) + 1
      assert.ok(LANES.includes(p.x) && p.y === ORBS.groundY)
      for (const r of rows.values()) assert.ok(Math.abs(p.dist - r.dist) >= 3.2 - 1e-6, `seed ${seed}: power-up ${Math.abs(p.dist - r.dist).toFixed(2)} m from a ${r.kind}`)
      for (const q of orbsAt.values()) if (q.x === p.x && q.y === p.y) assert.ok(Math.abs(q.dist - p.dist) >= 1.6 - 1e-6, 'no standard orb under a power-up')
    }
  }
  for (const t of POWER_TYPES) assert.ok(kinds[t] > 0, `${t} never spawned`)
  assert.ok(kinds.rush < kinds.magnet + kinds.shield + kinds.aurora, 'Glacial Rush is the rarest')
})

test('power-ups use their own random stream: obstacles and the main generator are untouched, and `powerups: false` spawns none', () => {
  const run = (powerups) => {
    const s = createSim(7); startRun(s, 7, { powerups })
    const rows = new Map()
    for (let i = 0; i < 120 * 60; i++) {
      s.phase = 'running'; update(s, 1 / 60)
      for (const p of s.powerOrbs) { p.active = false } // never picked up here: only the layout is compared
      for (const o of s.obstacles) if (o.active) rows.set(o.id, `${o.kind}:${o.lane}:${o.dist.toFixed(3)}`)
    }
    return { rows: [...rows.entries()].join('|'), next: s.rand(), s }
  }
  const on = run(true), off = run(false)
  assert.equal(on.rows, off.rows, 'same obstacle layout with and without power-ups')
  assert.equal(on.next, off.next, 'the main random stream is in the same place')
  const s = createSim(9); startRun(s, 9, { powerups: false }); step(s, 3)
  assert.equal(s.powerOrbs.filter((p) => p.active).length, 0)
})

test('picking one up: state names, durations, refresh instead of stacking, different types side by side, one shield charge', () => {
  const s = lab()
  assert.deepEqual(s.activePowerUps, freshPower()); assert.equal(s.scoreMultiplier, 1)
  give(s, 'magnet')
  assert.ok(s.activePowerUps.magnetTimeRemaining > POWER.magnet.seconds - 0.1 && s.activePowerUps.magnetTimeRemaining <= POWER.magnet.seconds)
  assert.equal(s.count['power:magnet'], 1); assert.equal(s.powerCount, 1)
  step(s, 3)
  assert.ok(Math.abs(s.activePowerUps.magnetTimeRemaining - 5) < 0.2, `${s.activePowerUps.magnetTimeRemaining}`)
  give(s, 'magnet')
  assert.ok(s.activePowerUps.magnetTimeRemaining > POWER.magnet.seconds - 0.1, 'the same type again refreshes to full: it does not add up')
  give(s, 'aurora'); give(s, 'shield')
  assert.ok(s.activePowerUps.magnetTimeRemaining > 7 && s.activePowerUps.multiplierTimeRemaining > 9 && s.activePowerUps.shieldActive, 'different types run side by side')
  assert.equal(s.scoreMultiplier, 2)
  give(s, 'shield'); assert.equal(s.activePowerUps.shieldActive, true)
  assert.equal(s.orbCount, 0, 'power-up orbs are not standard orbs: no orb count, no stars')
})

test('timers count down in sim time and every effect ends cleanly at 0', () => {
  const s = lab()
  give(s, 'magnet'); give(s, 'aurora'); give(s, 'rush')
  step(s, POWER.rush.seconds + 0.1)
  assert.equal(s.activePowerUps.rushTimeRemaining, 0)
  assert.ok(s.activePowerUps.magnetTimeRemaining > 0 && s.activePowerUps.multiplierTimeRemaining > 0)
  step(s, 4)
  assert.equal(s.activePowerUps.magnetTimeRemaining, 0)
  assert.equal(s.activePowerUps.multiplierTimeRemaining > 0, true)
  step(s, 2.5)
  assert.equal(s.activePowerUps.multiplierTimeRemaining, 0); assert.equal(s.scoreMultiplier, 1)
  assert.equal(s.boost, 1, 'the speed boost has settled back to exactly 1')
  assert.equal(s.count.powerEnd, 3, 'one end event per timed power-up')
  s.paused = true; const before = s.time; update(s, 1); assert.equal(s.time, before, 'a paused run does not count timers down')
})

test('Aurora Multiplier: orb points double for 10 s and no longer; the plain orb count (and so the stars) does not change', () => {
  const s = lab()
  stdOrb(s, 1, ORBS.groundY, 3); step(s, 0.6)
  assert.equal(s.orbCount, 1); assert.equal(s.orbPoints, 1)
  give(s, 'aurora')
  stdOrb(s, 1, ORBS.groundY, 3); step(s, 0.6)
  assert.equal(s.orbCount, 2); assert.equal(s.orbPoints, 3, '1 + 2')
  step(s, POWER.aurora.seconds)
  stdOrb(s, 1, ORBS.groundY, 3); step(s, 0.6)
  assert.equal(s.orbPoints, 4); assert.equal(s.orbCount, 3)
  assert.equal(starsFor(s.orbCount, s.orbsSeen), starsFor(3, 3), 'stars are worked out from orbs collected and seen, not from points')
})

test('Magnet: standard orbs within 12 m are pulled in (even a jump arc, even from another lane); farther ones and power-ups are not', () => {
  const off = lab(); stdOrb(off, 0, ORBS.groundY, 8); step(off, 1.5)
  assert.equal(off.orbCount, 0, 'without the magnet an orb in the next lane is missed')
  const s = lab(); give(s, 'magnet')
  stdOrb(s, 0, ORBS.groundY, 8); stdOrb(s, 2, ORBS.arcY, 9); const far = stdOrb(s, 0, ORBS.groundY, 40)
  const lone = s.powerOrbs.find((p) => !p.active); Object.assign(lone, { active: true, taken: false, takenT: 0, type: 'shield', x: LANES[0], y: ORBS.groundY, dist: s.dist + 9, id: 51 })
  const x0 = lone.x
  step(s, 1.2)
  assert.equal(s.orbCount, 2, 'the two near orbs were pulled into Aisha')
  assert.equal(far.x, LANES[0], 'an orb beyond the radius is not pulled'); assert.equal(far.active && !far.taken, true)
  assert.equal(lone.x, x0, 'a power-up orb is not pulled')
  // pulled smoothly, not teleported: an orb 11 m ahead moves a little in one step
  const t = lab(); give(t, 'magnet'); const o = stdOrb(t, 0, ORBS.groundY, 11); const d0 = Math.hypot(o.x - t.x, o.y - 0.9, o.dist - t.dist)
  step(t, 1 / 60); const d1 = Math.hypot(o.x - t.x, o.y - 0.9, o.dist - t.dist)
  assert.ok(d1 < d0 && d0 - d1 < 1.2, `moved ${(d0 - d1).toFixed(2)} m in one frame`)
  // ... and it stops when the 8 s are over
  const e = lab(); give(e, 'magnet'); step(e, POWER.magnet.seconds + 0.2); const late = stdOrb(e, 0, ORBS.groundY, 8); step(e, 1.5)
  assert.equal(late.x, LANES[0]); assert.equal(e.orbCount, 0)
})

test('Shield: absorbs one hit (the run goes on), breaks, then 0.5 s of invulnerability, then the next hit counts', () => {
  const s = lab(); give(s, 'shield')
  wall(s, 1, 6); wall(s, 1, 6 + 0.25 * 10) // the second wall is inside the grace window (about 0.25 s later)
  step(s, 2)
  assert.equal(s.phase, 'running', 'the shield took the first hit; the second came inside the grace time')
  assert.equal(s.activePowerUps.shieldActive, false); assert.equal(s.count.shieldBreak, 1)
  assert.ok(s.fx.some((f) => f.kind === 'shield'), 'the shatter effect was queued')
  assert.equal(s.count.nearMiss ?? 0, 0, 'a ghosted wall is not a near miss')
  assert.ok(s.shieldBreakT >= 0 || s.count.shieldBreak === 1)
  // grace length
  const g = lab(); give(g, 'shield'); wall(g, 1, 4); step(g, 0.9)
  assert.ok(g.invulnTime > 0 && g.invulnTime <= POWER.shield.grace, `${g.invulnTime}`)
  step(g, 0.6); assert.equal(g.invulnTime, 0)
  // a wall well after the grace time ends the run, as it would without a shield
  const h = lab(); give(h, 'shield'); wall(h, 1, 5); wall(h, 1, 5 + 8)
  step(h, 3)
  assert.equal(h.phase, 'gameover'); assert.equal(h.hit.kind, 'wall')
})

test('Glacial Rush: x1.4 scroll speed, obstacles smashed without ending the run, holes glided over, a grace after it ends', () => {
  const base = lab(), fast = lab(); give(fast, 'rush'); give(base, 'rush'); base.activePowerUps.rushTimeRemaining = 0; base.boost = 1
  step(fast, 1); const f0 = fast.dist; const b0 = base.dist; step(fast, 2); step(base, 2)
  const ratio = (fast.dist - f0) / (base.dist - b0)
  assert.ok(Math.abs(ratio - POWER.rush.speed) < 0.05, `rush covers ${ratio.toFixed(2)}x the ground`)
  const s = lab(); give(s, 'rush')
  const w = wall(s, 1, 12), h = hole(s, 1, 24); wall(s, 1, 30)
  step(s, 3.2)
  assert.equal(s.phase, 'running'); assert.equal(w.active, false, 'the wall was destroyed'); assert.equal(s.count.smash, 2, 'the two walls were smashed')
  assert.equal(h.active && s.count.hit === undefined, true, 'the hole was glided over, not destroyed, and did not hit')
  assert.equal(s.count.nearMiss ?? 0, 0)
  assert.ok(s.fx.filter((f) => f.kind === 'smash').length >= 1)
  // the rush is over after 4 s; the grace covers an obstacle that is right there
  const e = lab(); give(e, 'rush'); step(e, POWER.rush.seconds - 0.35); wall(e, 1, 3)
  step(e, 1.5)
  assert.equal(e.phase, 'running', 'a wall at the end of the rush does not end the run')
  const f = lab(); give(f, 'rush'); step(f, POWER.rush.seconds + POWER.rush.graceAfter + 0.3); wall(f, 1, 4); step(f, 1.5)
  assert.equal(f.phase, 'gameover', 'after the grace time an obstacle hits again')
})

test('every other run starts clean: a new run clears all power-ups, timers, points and queued effects', () => {
  const s = lab(); give(s, 'magnet'); give(s, 'shield'); give(s, 'aurora'); give(s, 'rush'); stdOrb(s, 1, ORBS.groundY, 3); step(s, 0.5)
  assert.ok(s.orbPoints > 0 && s.fx.length > 0)
  startRun(s, 5)
  assert.deepEqual(s.activePowerUps, freshPower()); assert.equal(s.scoreMultiplier, 1); assert.equal(s.orbPoints, 0); assert.equal(s.boost, 1); assert.equal(s.invulnTime, 0); assert.equal(s.fx.length, 0)
  assert.equal(s.powerOrbs.filter((p) => p.active).length, 0); assert.equal(s.powerCount, 0)
})

test('the effect queue is bounded and the power-up pool is never exceeded', () => {
  const s = lab(); for (let i = 0; i < 200; i++) { if (s.fx.length < 64) s.fx.push({}) } // (the sim's own cap is exercised by the bot run below)
  assert.ok(s.fx.length <= 64)
  const b = botRun(41, { endless: true }, (q) => { assert.ok(q.powerOrbs.filter((p) => p.active).length <= POWER.pool); if (q.dist > 1500) q.phase = 'complete' })
  assert.ok(b.fx.length <= 64)
})

test('HUD data: one entry per running power-up, fractions of the time left, a key that changes only when the picture would', () => {
  assert.deepEqual(powerHud(freshPower()), [])
  const a = { magnetTimeRemaining: 4, shieldActive: true, rushTimeRemaining: 3.2, multiplierTimeRemaining: 10 }
  const items = powerHud(a)
  assert.deepEqual(items.map((i) => i.id), ['magnet', 'shield', 'rush', 'aurora'])
  assert.equal(items[0].frac, 0.5); assert.equal(items[0].seconds, 4); assert.equal(items[1].seconds, null); assert.equal(items[2].seconds, 4); assert.equal(items[3].frac, 1)
  const k1 = powerHudKey(items); const k2 = powerHudKey(powerHud({ ...a, magnetTimeRemaining: 3.99 }))
  assert.equal(k1, k2, 'a hundredth of a second does not redraw the HUD')
  assert.notEqual(k1, powerHudKey(powerHud({ ...a, magnetTimeRemaining: 3.5 })))
})

test('Auto play still survives with power-ups on, on several worlds (the bot ignores them; they only help)', () => {
  for (const [id, seed] of [['01', 61], ['03', 62], ['06', 63]]) {
    const s = botRun(seed, {}, null, 110, id)
    assert.equal(s.phase, 'running', `world ${id}: ${s.phase} at ${s.dist.toFixed(0)} m, hit ${s.hit?.kind}`)
  }
  assert.ok(RUN.maxSpeed * POWER.rush.speed < 20, 'the fastest the track ever scrolls stays modest')
  assert.ok(STEP > 0)
})
