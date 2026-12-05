import test from 'node:test'
import assert from 'node:assert/strict'
import { MISSIONS, emptyLocker, sanitizeLocker, applyRun, claimMission, buyCosmetic, equipCosmetic, describeMissions, runMetrics, loadLocker, saveLocker, claimable, LOCKER_KEY } from '../src/runner/missions.js'
import { COSMETICS, describeCosmetics, equippedColor, DEFAULT_EQUIPPED } from '../src/runner/cosmetics.js'
import { startRun, update, STEP, createSim } from '../src/runner/sim/sim.js'
import { createBot, botStep } from '../src/runner/sim/bot.js'
import { emptyProgress } from '../src/runner/progress.js'
import { usableOutfit, OUTFITS } from '../src/runner/outfits.js'

const run = (o = {}) => ({ orbs: 0, distance: 0, powerUps: 0, completions: 0, rushSmashes: 0, shieldBlocks: 0, nearMisses: 0, ...o })

test('mission ids are unique and every cosmetic id is unique, with a free default for each equippable category', () => {
  assert.equal(new Set(MISSIONS.map((m) => m.id)).size, MISSIONS.length)
  assert.equal(new Set(COSMETICS.map((c) => c.id)).size, COSMETICS.length)
  for (const id of Object.values(DEFAULT_EQUIPPED)) assert.equal(COSMETICS.find((c) => c.id === id).costStars, 0)
})

test('single-run missions keep the best run, cumulative ones add up, and both stop at the target', () => {
  let l = emptyLocker()
  l = applyRun(l, run({ orbs: 10, distance: 300 })).locker
  l = applyRun(l, run({ orbs: 8, distance: 500 })).locker
  const d = Object.fromEntries(describeMissions(l).map((m) => [m.id, m]))
  assert.equal(d['orbs-run-25'].currentValue, 10) // best of one run, not the sum
  assert.equal(d['orbs-total-150'].currentValue, 18) // the sum
  assert.equal(d['dist-run-800'].currentValue, 500)
  const big = applyRun(l, run({ orbs: 9999 })).locker
  assert.equal(describeMissions(big).find((m) => m.id === 'orbs-total-150').currentValue, 150)
})

test('a mission completes once, pays once when claimed, and cannot be claimed twice or early', () => {
  let l = emptyLocker()
  assert.equal(claimMission(l, 'shield-1'), l) // nothing to claim yet
  const r = applyRun(l, run({ shieldBlocks: 1 }))
  assert.deepEqual(r.done, ['shield-1'])
  assert.deepEqual(applyRun(r.locker, run({ shieldBlocks: 1 })).done, []) // not reported again
  assert.equal(claimable(r.locker), 1)
  const c = claimMission(r.locker, 'shield-1')
  assert.equal(c.stars, MISSIONS.find((m) => m.id === 'shield-1').reward)
  assert.equal(claimMission(c, 'shield-1'), c)
  assert.equal(claimable(c), 0)
})

test('buying needs the stars and spends them; equipping needs ownership; free items are always usable', () => {
  let l = { ...emptyLocker(), stars: 25 }
  assert.equal(buyCosmetic(l, 'trail-rose'), l) // 50 stars: too dear
  assert.equal(equipCosmetic(l, 'trail-snow'), l) // not owned
  l = buyCosmetic(l, 'trail-snow')
  assert.equal(l.stars, 5)
  assert.equal(buyCosmetic(l, 'trail-snow'), l) // already owned
  l = equipCosmetic(l, 'trail-snow')
  assert.equal(equippedColor(l, 'TRAIL'), '#eaf6ff')
  l = equipCosmetic(l, 'trail-none')
  assert.equal(equippedColor(l, 'TRAIL'), null)
  assert.equal(equippedColor(emptyLocker(), 'SHIELD_STYLE'), '#7fd6ff')
  assert.equal(equipCosmetic(l, 'outfit-ember'), l) // outfits go through the settings
})

test('a bought outfit opens in the picker, an unbought one falls back to the original', () => {
  const p = emptyProgress()
  assert.equal(usableOutfit('orchid', p).id, 'frost')
  assert.equal(usableOutfit('orchid', { ...p, owned: ['outfit-orchid'] }).id, 'orchid')
  const items = describeCosmetics({ ...emptyLocker(), owned: ['outfit-orchid'] }, 'orchid', p)
  assert.equal(items.find((c) => c.id === 'outfit-orchid').equipped, true)
  assert.equal(items.find((c) => c.id === 'outfit-meadow').unlocked, false)
  assert.equal(items.find((c) => c.id === 'outfit-frost').unlocked, true)
  assert.ok(describeCosmetics(emptyLocker(), 'frost', p, true).filter((c) => c.category === 'OUTFIT').every((c) => c.unlocked))
  assert.ok(OUTFITS.length >= 7)
})

test('sanitize: garbage, tampered stars/equips and unknown ids never break the locker', () => {
  assert.deepEqual(sanitizeLocker(null), emptyLocker())
  assert.deepEqual(sanitizeLocker({ version: 2 }), emptyLocker())
  const s = sanitizeLocker({ version: 1, stars: -5, owned: ['trail-rose', 'nope', 'trail-none', 7], equipped: { TRAIL: 'trail-ember', SHIELD_STYLE: 'trail-rose', CAPE_COLOR: 'cape-red' }, missions: { 'shield-1': { value: 99, claimed: true }, 'finish-3': { value: 1, claimed: true } } })
  assert.equal(s.stars, 0)
  assert.deepEqual(s.owned, ['trail-rose']) // free and unknown ids are dropped
  assert.equal(s.equipped.TRAIL, 'trail-none') // not owned
  assert.equal(s.equipped.SHIELD_STYLE, 'shield-ice') // wrong category
  assert.equal(s.equipped.CAPE_COLOR, 'cape-none')
  assert.equal(s.missions['shield-1'].value, 1) // capped at the target
  assert.equal(s.missions['shield-1'].claimed, true)
  assert.equal(s.missions['finish-3'].claimed, false) // cannot be claimed before it is done
})

test('persistence round-trips and a broken store is an empty locker', () => {
  const mem = new Map(); const st = { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, v) }
  const l = { ...emptyLocker(), stars: 12, owned: ['cape-red'] }
  assert.ok(saveLocker(l, st)); assert.deepEqual(loadLocker(st), sanitizeLocker(l))
  mem.set(LOCKER_KEY, '{bad'); assert.deepEqual(loadLocker(st), emptyLocker())
  assert.deepEqual(loadLocker({ getItem() { throw new Error('blocked') } }), emptyLocker())
})

test('the sim counts a run for the missions the same way every time, and the counters change nothing else', () => {
  const play = (seed) => {
    const sim = createSim(seed); startRun(sim, seed); const bot = createBot(); sim.driver = (q) => botStep(q, bot)
    for (let i = 0; i < 120 * 90 && sim.phase === 'running'; i++) update(sim, STEP)
    return { stats: { ...sim.stats }, m: runMetrics(sim), phase: sim.phase }
  }
  const a = play(7), b = play(7)
  assert.deepEqual(a, b)
  assert.ok(a.m.distance > 100 && a.m.orbs > 0)
  assert.ok([1, 2, 3, 4].some((k) => play(k).stats.nearMisses > 0), 'the bot gets near misses on some seed')
  assert.deepEqual(Object.keys(a.stats).sort(), ['nearMisses', 'rushSmashes', 'shieldBlocks'])
})
