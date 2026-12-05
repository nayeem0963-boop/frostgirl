// 7.5 Dynamic weather and lighting: the pure rules (sim/weather.js) and how the simulation carries the state. All of it is cosmetic.
import test from 'node:test'
import assert from 'node:assert/strict'
import { createSim, startRun, update, STEP } from '../src/runner/sim/sim.js'
import { createBot, botStep } from '../src/runner/sim/bot.js'
import { themeFor, worldIds, runnerThemes } from '../src/worlds/runnerThemes.js'
import { WEATHER, PALETTES, BLEND, cycleProgress, nightAt, phaseOf, paletteWeights, lightBudget, MIN_LIGHT_SHARE, snowParams, auroraShown, squallFog, SQUALL_FOG } from '../src/runner/sim/weather.js'

const seconds = (s, t) => { for (let i = 0; i < Math.round(t / STEP) && s.phase === 'running'; i++) update(s, STEP) }
function lab(world = '01', seed = 1, opts = {}) {
  const s = createSim(seed, themeFor(world)); startRun(s, seed, { powerups: false, hazards: false, ...opts })
  for (const o of s.obstacles) o.active = false
  s.gen.lastPos = 1e9; s.gen.done = true
  return s
}

test('the cycle: day, then dusk, then twilight, smooth and monotonic over a level', () => {
  assert.equal(nightAt(0), 0); assert.equal(nightAt(1), 1); assert.equal(nightAt(WEATHER.day), 0); assert.equal(nightAt(WEATHER.twilight), 1)
  let prev = 0, phases = []
  for (let i = 0; i <= 1000; i++) {
    const n = nightAt(i / 1000)
    assert.ok(n >= prev - 1e-12, 'never goes back during a level'); assert.ok(n - prev < 0.01, `a smooth step at ${i / 1000}`)
    prev = n; const p = phaseOf(n); if (phases[phases.length - 1] !== p) phases.push(p)
  }
  assert.deepEqual(phases, ['day', 'dusk', 'twilight'])
  assert.equal(cycleProgress(750, 1500, false), 0.5); assert.equal(cycleProgress(9999, 1500, false), 1); assert.equal(cycleProgress(-5, 1500, false), 0)
  // Endless dusks and then dawns again, forever
  const H = WEATHER.endlessHalf
  assert.equal(cycleProgress(0, null, true), 0); assert.equal(cycleProgress(H, null, true), 1); assert.ok(Math.abs(cycleProgress(2 * H, null, true)) < 1e-9); assert.ok(Math.abs(cycleProgress(1.5 * H, null, true) - 0.5) < 1e-9)
})

test('palette weights always sum to 1: day -> dusk -> twilight', () => {
  for (let i = 0; i <= 100; i++) { const w = paletteWeights(i / 100); assert.ok(Math.abs(w.day + w.dusk + w.twilight - 1) < 1e-12); assert.ok(w.day >= 0 && w.dusk >= 0 && w.twilight >= 0) }
  assert.deepEqual(paletteWeights(0), { day: 1, dusk: 0, twilight: 0 }); assert.deepEqual(paletteWeights(1), { day: 0, dusk: 0, twilight: 1 }); assert.equal(paletteWeights(0.5).dusk, 1)
})

test('readability: the twilight keeps most of the day\'s light, and the fog never closes in below 160 m', () => {
  for (const id of worldIds) {
    const l = runnerThemes[id].light
    const day = lightBudget(l)
    const tw = lightBudget({ hemiIntensity: l.hemiIntensity + (PALETTES.twilight.light.hemiIntensity - l.hemiIntensity) * BLEND, ambientIntensity: l.ambientIntensity + (PALETTES.twilight.light.ambientIntensity - l.ambientIntensity) * BLEND, sunIntensity: l.sunIntensity + (PALETTES.twilight.light.sunIntensity - l.sunIntensity) * BLEND * 0.6 })
    assert.ok(tw >= day * MIN_LIGHT_SHARE, `world ${id}: twilight ${tw.toFixed(2)} vs day ${day.toFixed(2)}`)
    const dusk = lightBudget({ hemiIntensity: l.hemiIntensity + (PALETTES.dusk.light.hemiIntensity - l.hemiIntensity) * BLEND, ambientIntensity: l.ambientIntensity + (PALETTES.dusk.light.ambientIntensity - l.ambientIntensity) * BLEND, sunIntensity: l.sunIntensity + (PALETTES.dusk.light.sunIntensity - l.sunIntensity) * BLEND * 0.6 })
    assert.ok(dusk >= day * MIN_LIGHT_SHARE, `world ${id} dusk`)
    const f = runnerThemes[id].fog
    assert.ok(squallFog(f.near * PALETTES.twilight.fogScale.near, f.far * PALETTES.twilight.fogScale.far, 1).far >= SQUALL_FOG.min)
  }
  assert.equal(squallFog(10, 50, 1).far, SQUALL_FOG.min, 'the floor holds even in thick mist')
  assert.equal(squallFog(70, 520, 0).far, 520, 'no squall, no change')
})

test('a run starts in Alpine day with light snow and a dark sky, and ends in twilight with an aurora', () => {
  const s = lab('01', 3); assert.equal(s.lightingPhase, 'day'); assert.equal(s.lightingT, 0); assert.equal(s.weatherType, 'snow'); assert.equal(s.auroraIntensity, 0); assert.equal(s.squall, 0)
  seconds(s, 0.5); assert.equal(s.lightingPhase, 'day')
  s.dist = s.world.finishDistance * 0.45; seconds(s, 0.1); assert.equal(s.lightingPhase, 'dusk')
  s.dist = s.world.finishDistance * 0.9; seconds(s, 6); assert.equal(s.lightingPhase, 'twilight'); assert.ok(s.auroraIntensity > 0.4, `aurora ${s.auroraIntensity}`)
  startRun(s, 4); assert.equal(s.lightingPhase, 'day'); assert.equal(s.auroraIntensity, 0)
})

test('weather: a squall every 35-60 s, 8-12 s long, eased in and out; deterministic per seed; its own stream', () => {
  const run = (seed) => {
    const s = lab('04', seed); const starts = []; let prev = 'snow', heavy = 0, maxSq = 0, last = 0
    for (let i = 0; i < 120 * 330; i++) {
      update(s, STEP); maxSq = Math.max(maxSq, s.squall)
      if (s.weatherType === 'squall' && prev === 'snow') starts.push(s.time)
      if (s.weatherType === 'squall') heavy += STEP
      prev = s.weatherType
      assert.ok(Math.abs(s.squall - last) < 0.01, 'the squall eases, it never jumps'); last = s.squall
    }
    return { starts, heavy, maxSq }
  }
  const a = run(5), b = run(5), c = run(6)
  assert.deepEqual(a, b, 'the same seed, the same weather'); assert.notDeepEqual(a.starts, c.starts)
  assert.ok(a.starts.length >= 3 && a.starts.length <= 9, `squalls in 330 s: ${a.starts.length}`)
  assert.ok(a.starts[0] >= WEATHER.squall.first[0] - 1e-6 && a.starts[0] <= WEATHER.squall.first[1] + 1e-6, `first at ${a.starts[0]}`)
  for (let i = 1; i < a.starts.length; i++) { const g = a.starts[i] - a.starts[i - 1]; assert.ok(g >= 35 - 0.05 && g <= 60 + 0.05, `start to start ${g.toFixed(1)}`) }
  assert.ok(a.maxSq > 0.8, `a squall gets heavy: ${a.maxSq}`)
  const per = a.heavy / a.starts.length; assert.ok(per >= 8 - 0.1 && per <= 12 + 0.1, `each lasts ${per.toFixed(1)} s`)
})

test('the aurora: grows in the twilight, is always there in the aurora worlds, and an Aurora Multiplier boosts it', () => {
  const dayRun = lab('01', 2); seconds(dayRun, 4); assert.equal(dayRun.auroraIntensity, 0, 'no aurora in the day')
  assert.ok(themeFor('06').aurora > 0 && themeFor('07').aurora > 0 && themeFor('01').aurora === 0)
  const w6 = lab('06', 2); seconds(w6, 8); assert.ok(w6.auroraIntensity > 0.25 && w6.auroraIntensity <= themeFor('06').aurora + 1e-9, `${w6.auroraIntensity}`)
  const calm = lab('01', 2), boosted = lab('01', 2)
  for (const s of [calm, boosted]) { s.dist = s.world.finishDistance * 0.9 }
  boosted.scoreMultiplier = 2
  seconds(calm, 10); seconds(boosted, 10)
  assert.ok(boosted.auroraIntensity > calm.auroraIntensity + 0.2, `${boosted.auroraIntensity} vs ${calm.auroraIntensity}`)
  assert.ok(boosted.auroraIntensity <= 1)
  boosted.scoreMultiplier = 1; seconds(boosted, 10); assert.ok(Math.abs(boosted.auroraIntensity - calm.auroraIntensity) < 0.02, 'it fades back when the multiplier ends')
  // an actual Aurora Multiplier pickup does it too
  const r = lab('01', 2); r.dist = r.world.finishDistance * 0.9; seconds(r, 10); const before = r.auroraIntensity
  const p = r.powerOrbs[0]; Object.assign(p, { active: true, taken: false, takenT: 0, type: 'aurora', x: 0, y: 0.9, dist: r.dist + 0.3, id: 9 }); seconds(r, 6)
  assert.ok(r.scoreMultiplier === 2 && r.auroraIntensity > before + 0.1)
})

test('snow parameters follow the weather; Reduce motion makes it calmer and sparser', () => {
  const calm = snowParams({ squall: 0, windForce: 0, wind: { t: -1 } }), storm = snowParams({ squall: 1, windForce: 0, wind: { t: -1 } })
  assert.ok(storm.density > calm.density && storm.fall > calm.fall && storm.drift > calm.drift && storm.size > calm.size)
  assert.ok(storm.density <= 1 && calm.density > 0.4)
  const gust = snowParams({ squall: 0, windForce: 1.4, wind: { t: 1.5 } }), none = snowParams({ squall: 0, windForce: 1.4, wind: { t: -1 } })
  assert.ok(gust.drift > calm.drift + 3, 'a wind gust leans the snow'); assert.equal(none.drift, calm.drift, 'no gust, no lean')
  assert.ok(snowParams({ squall: 0, windForce: -1.4, wind: { t: 1.5 } }).drift < calm.drift, 'and the other way')
  const rs = snowParams({ squall: 1, windForce: 0, wind: { t: -1 } }, true)
  assert.ok(rs.fall < storm.fall * 0.5 && rs.drift < storm.drift * 0.5 && rs.density < storm.density, `reduced: ${JSON.stringify(rs)}`)
  assert.ok(rs.fall <= 1 && rs.drift <= 1.5, 'under the normal light-snow speed')
  assert.ok(auroraShown({ auroraIntensity: 1 }, true) < auroraShown({ auroraIntensity: 1 }, false))
})

test('weather never touches the game: same obstacles and same bot result whatever the weather does', () => {
  const play = (seed, tweak) => {
    const s = createSim(seed, themeFor('03')); startRun(s, seed, { auto: true })
    const bot = createBot(); s.driver = (q) => botStep(q, bot)
    const rows = []
    for (let t = 0; t < 400 && s.phase === 'running'; t += 1 / 60) { tweak?.(s); update(s, 1 / 60); for (const o of s.obstacles) if (o.active && !rows.includes(o.id)) rows.push(o.id) }
    return { phase: s.phase, dist: s.dist, time: s.time, rows: rows.length, count: { ...s.count }, lane: s.lane }
  }
  const a = play(8), b = play(8, (s) => { s.weatherType = 'squall'; s.squall = 1; s.auroraIntensity = 1; s.lightingT = 1 })
  assert.equal(a.phase, 'complete'); assert.deepEqual(a, b)
  assert.deepEqual(play(8), a, 'deterministic')
})

test('every world has valid weather data', () => {
  for (const id of worldIds) { const a = runnerThemes[id].aurora; assert.ok(typeof a === 'number' && a >= 0 && a <= 1, id) }
})
