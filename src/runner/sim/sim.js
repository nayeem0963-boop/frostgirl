// Pure runner simulation (no React / three): state machine, player physics,
// obstacle pool + spawner, and collision. Fixed-step so it is deterministic.
import { NEAR_MISS, LANES, PLAYER, RUN, OBSTACLES, ANIM, ORBS, LEVEL, WOLF, SHARD, HOLE, HAZARD } from '../config.js'
import { starsFor } from '../progress.js'
import { mistAt, fogAt, visionRange } from './mist.js'
import { gustAt, avoidGust } from './gust.js'
import { DEFAULT_DIFFICULTY, modeOf, weightsFor } from './difficulty.js'
import { nextPattern, sig, openLanes } from './patterns.js'
import { themeFor } from '../../worlds/runnerThemes.js'
import { POWER, freshPower, pickType, nextPowerGap } from '../power.js'
import { curvatureAtDist, driftTarget, freshWind, nextWindGap, windEnvelope } from './hazards.js'
import { WEATHER, freshWeather, stepWeather } from './weather.js'

export const STEP = 1 / 120
export const POOL = 24
export const DIFFICULTY_SECONDS = 150 // run time until the generator is at full difficulty

export function mulberry32(a) {
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** Run-clip playback rate for a ground speed: the stance foot keeps pace with the ground. */
export const runRate = (speed) => Math.min(ANIM.maxRate, Math.max(ANIM.minRate, speed / ANIM.strideSpeed))
/** Fraction of the ground speed the feet do NOT cover at that playback rate (0 = no sliding). */
export const footSlip = (speed) => Math.max(0, 1 - (runRate(speed) * ANIM.strideSpeed) / speed)

/** Queue an event for the renderer and count it (counters survive for tests / stats). */
function emit(sim, name) {
  sim.events.push(name)
  sim.count[name] = (sim.count[name] ?? 0) + 1
}

/** Queue a visual effect for the renderer (particle bursts). Position: x / y in metres, `ahead` metres in front of the runner. The scene empties the queue every frame; the cap keeps it bounded when nothing draws. */
function fx(sim, kind, x, y, ahead, type = null) {
  if (sim.fx.length < 64) sim.fx.push({ kind, x, y, ahead, type })
}

export function createSim(seed = 1, world = themeFor('01')) {
  return {
    world, // this world's runner data (pattern weights, finish distance, ...): src/worlds/runnerThemes.js
    phase: 'ready', // ready | running | gameover | complete (crossed the finish line)
    paused: false,
    seed,
    rand: mulberry32(seed),
    time: 0,
    dist: 0,
    speed: 0,
    lane: 1, // target lane index
    queued: null, // one buffered lane change {dir, ttl}
    x: 0, vx: 0, laneFrom: 0, laneT: 1,
    y: 0, vy: 0, grounded: true,
    airT: 0, airTotal: 0, airP: 0, // jump progress 0..1 (drives the jump pose)
    jumpBuf: 0,
    duck: 0, // seconds of duck left (collider is low while > 0)
    duckT: 0, // 0..1 eased, for the pose / lean only
    landT: 0,
    anim: 'idle',
    gen: { n: 0, history: [], lastRow: null, lastPos: 0, done: false },
    hit: null, // the obstacle that ended the run
    hitT: 0, // seconds since the hit
    knock: 0, // 0..1 eased knock-back after a hit (visual)
    count: {}, // lifetime event counters: jump, duck, lane, land, hit, start
    tally: { passed: {}, close: {}, closeInMist: 0, closeAfterGust: 0, holesJumped: 0, lastGust: -1e9 }, // this run's counts, for the world challenges
    events: [], // 'jump' | 'land' | 'lane' | 'duck' | 'hit' | 'start' | 'orb' | 'gust' | 'nearMiss' | 'complete'
    obstacles: Array.from({ length: POOL }, () => ({ active: false, kind: 'wall', x: 0, dist: 0, id: 0 })),
    orbs: Array.from({ length: ORBS.pool }, () => ({ active: false, taken: false, takenT: 0, x: 0, y: 0, dist: 0, id: 0 })),
    stars: 0, // set on completion: 1 to 3
    doneT: 0, // seconds since crossing the line
    nextGust: 0, // index of the next gust that has not blown yet (World 06)
    mist: 0, // 0..1: how thick the mist is here (World 05); the renderer reads it for the fog
    vision: 1e9, // how far ahead things can be seen through the fog: the Auto play bot only reacts to what it can see
    orbCount: 0, // orbs collected this run
    orbsSeen: 0, // orbs spawned this run
    orbsMissed: 0, // orbs that went past her untaken (collected + missed = the orbs she has actually reached; the share of those is what a crash summary shows)
    difficulty: DEFAULT_DIFFICULTY,
    endless: false,
    auto: false, // Auto play: watch-only, the bot drives (see sim/bot.js)
    driver: null, // called before every fixed step in Auto play
    nextId: 1,
    // power-up orbs (7.3, power.js): their own pool and random stream, so obstacles and standard orbs are laid out exactly as before
    powerups: true,
    powerOrbs: Array.from({ length: POWER.pool }, () => ({ active: false, taken: false, takenT: 0, type: 'magnet', x: 0, y: 0, dist: 0, id: 0 })),
    powerGen: { rand: mulberry32((seed ^ POWER.seedSalt) >>> 0), nextAt: POWER.first, last: null, n: 1 },
    activePowerUps: freshPower(),
    scoreMultiplier: 1, // 2 while the Aurora Multiplier runs
    orbPoints: 0, // orbs collected this run x the multiplier at the time (the HUD counter); orbCount stays the plain count that the stars use
    powerCount: 0, // power-up orbs picked up this run
    stats: freshStats(), // mission counters (missions.js): plain tallies of this run, they never feed back into anything
    invulnTime: 0, // seconds of invulnerability left (after a shield breaks and after Glacial Rush ends)
    boost: 1, // scroll-speed factor: eases up to POWER.rush.speed during Glacial Rush
    shieldBreakT: -1, // seconds since the shield broke (-1 = not recently): the camera shakes briefly
    fx: [], // visual effect requests for the renderer
    // spiral hazards (7.4, hazards.js): boulders and crevasses are variants of wall / ridge rows; drift and wind move her sideways. Own random streams.
    hazards: true,
    hz: { rand: mulberry32((seed ^ HAZARD.seedSalt) >>> 0), windRand: mulberry32((seed ^ HAZARD.seedSalt ^ 0x51ed270b) >>> 0) },
    wind: { next: 1e9, t: -1, dir: 1 }, // next = run time of the next gust; t = seconds since its warning began (-1 = none)
    windForce: 0, // the sideways force on her right now (+ = right), after steering and Glacial Rush
    windOffset: 0, drift: 0, lateral: 0, // metres: the wind's push, the bend's push, and their sum (added to her lane position)
    steerDir: 0, steerT: 0, // the last lane press and how long it still counts as steering
    // weather and lighting (7.5, weather.js): cosmetic state the renderer eases toward; its own seeded stream, nothing here touches gameplay
    wx: { rand: mulberry32((seed ^ WEATHER.seedSalt) >>> 0) },
    lightingT: 0, lightingPhase: 'day', // 0 (Alpine day) .. 1 (twilight) by distance, and its name
    weatherType: 'snow', weatherTimer: 40, squall: 0, // 'snow' | 'squall', seconds until it changes, how heavy it is right now (eased 0..1)
    auroraIntensity: 0, // 0..1: the northern lights in the sky
  }
}

export function startRun(sim, seed = sim.seed + 1, { auto = false, difficulty = DEFAULT_DIFFICULTY, endless = false, powerups = true, hazards = true } = {}) {
  sim.seed = seed
  sim.powerups = powerups // power-up orbs on (default) or off
  sim.hazards = hazards // spiral hazards (boulders, crevasses, drift, wind) on (default) or off
  sim.auto = auto
  sim.endless = endless // Endless: the world's obstacles forever, no finish line (a crash ends the run); stars and level bests are not touched
  sim.difficulty = difficulty // 'easy' | 'normal' | 'hard' (sim/difficulty.js): only the generator reads it
  if (!auto) sim.driver = null
  sim.rand = mulberry32(seed)
  Object.assign(sim, {
    phase: 'running', paused: false, time: 0, dist: 0, speed: RUN.startSpeed,
    lane: 1, queued: null, x: 0, vx: 0, laneFrom: 0, laneT: 1, y: 0, vy: 0, grounded: true,
    airT: 0, airTotal: 0, airP: 0, jumpBuf: 0, duck: 0, duckT: 0, landT: 0,
    anim: 'run', hit: null, hitT: 0, knock: 0, acc: 0,
    gen: { n: 0, history: [], lastRow: null, lastPos: RUN.startSpeed * RUN.safeSeconds, done: false },
  })
  for (const o of sim.obstacles) o.active = false
  for (const o of sim.orbs) { o.active = false; o.taken = false }
  for (const p of sim.powerOrbs) { p.active = false; p.taken = false }
  sim.powerGen = { rand: mulberry32((seed ^ POWER.seedSalt) >>> 0), nextAt: POWER.first, last: null, n: 1 }
  sim.powerGen.nextAt = POWER.first + sim.powerGen.rand() * 80 // the first one is somewhere between 150 and 230 m
  sim.activePowerUps = freshPower(); sim.scoreMultiplier = 1; sim.orbPoints = 0; sim.powerCount = 0; sim.stats = freshStats(); sim.invulnTime = 0; sim.boost = 1; sim.shieldBreakT = -1; sim.fx.length = 0
  sim.hz = { rand: mulberry32((seed ^ HAZARD.seedSalt) >>> 0), windRand: mulberry32((seed ^ HAZARD.seedSalt ^ 0x51ed270b) >>> 0) }
  sim.wind = freshWind(sim.hz.windRand); sim.windForce = 0; sim.windOffset = 0; sim.drift = 0; sim.lateral = 0; sim.steerDir = 0; sim.steerT = 0
  sim.wx = { rand: mulberry32((seed ^ WEATHER.seedSalt) >>> 0) }
  Object.assign(sim, { lightingT: 0, lightingPhase: 'day', squall: 0, auroraIntensity: 0, weatherType: 'snow' }); sim.weatherTimer = freshWeather(sim.wx.rand).timer
  sim.orbCount = 0; sim.orbsSeen = 0; sim.orbsMissed = 0; sim.stars = 0; sim.doneT = 0; sim.mist = 0; sim.vision = 1e9; sim.nextGust = 0
  sim.tally = { passed: {}, close: {}, closeInMist: 0, closeAfterGust: 0, holesJumped: 0, lastGust: -1e9 }
  sim.events.length = 0
  emit(sim, 'start')
  fillObstacles(sim)
}

export function resetToReady(sim) {
  startRun(sim)
  sim.phase = 'ready'
  sim.anim = 'idle'
  sim.speed = 0
  sim.events.length = 0
}

// ---- input commands ----------------------------------------------------------
export function command(sim, cmd, fromBot = false) {
  if (sim.phase !== 'running' || sim.paused) return false
  if (sim.auto && !fromBot) return false // Auto play is watch-only: player input is ignored
  if (cmd === 'left' || cmd === 'right') {
    const dir = cmd === 'left' ? -1 : 1
    sim.steerDir = dir; sim.steerT = HAZARD.wind.steerWindow // a press counts as steering for a moment, even at the edge lane: it leans against the wind
    if (sim.laneT < 0.5) { sim.queued = { dir, ttl: PLAYER.queueTime }; return false } // mid-glide: buffer ONE change
    const next = sim.lane + dir
    if (next < 0 || next > 2) return false
    sim.laneFrom = sim.x - sim.lateral
    sim.lane = next
    sim.laneT = 0
    sim.queued = null
    emit(sim, 'lane')
    return true
  }
  if (cmd === 'jump') {
    if (!sim.grounded) { if (sim.vy < 0) sim.jumpBuf = PLAYER.jumpBuffer; return false } // buffered; never a double jump
    launch(sim)
    return true
  }
  if (cmd === 'duck') {
    if (!sim.grounded) { sim.vy = Math.min(sim.vy, PLAYER.fastFall); return false }
    if (sim.duck > 0) return false
    sim.duck = PLAYER.duckTime
    emit(sim, 'duck')
    return true
  }
  return false
}

function launch(sim) {
  sim.vy = PLAYER.jumpVelocity
  sim.grounded = false
  sim.duck = 0
  sim.airT = 0
  const apex = (PLAYER.jumpVelocity ** 2) / (2 * PLAYER.gravityUp)
  sim.airTotal = PLAYER.jumpVelocity / PLAYER.gravityUp + Math.sqrt((2 * apex) / PLAYER.gravityDown)
  emit(sim, 'jump')
}

// ---- collision geometry ------------------------------------------------------
export function playerBox(sim, out = {}, ducked = sim.duck > 0 && sim.grounded) {
  out.x0 = sim.x - PLAYER.halfWidth; out.x1 = sim.x + PLAYER.halfWidth
  out.z0 = -PLAYER.halfDepth; out.z1 = PLAYER.halfDepth
  out.y0 = sim.y
  out.y1 = sim.y + (ducked ? PLAYER.duckHeight : PLAYER.standHeight)
  return out
}

export function obstacleBox(o, out = {}) {
  const d = OBSTACLES[o.variant ?? o.kind] // a boulder / crevasse variant has its own box
  out.x0 = o.x - d.halfW; out.x1 = o.x + d.halfW
  out.y0 = d.y0; out.y1 = d.y1
  out.dz0 = -d.halfD; out.dz1 = d.halfD // relative to the obstacle's own z
  return out
}

const pb = {}
const ob = {}
/** Swept in z: the obstacle moved from prevAhead to ahead (distance in front of the runner) this step. */
function hits(sim, o, prevAhead, ahead, ducked) {
  playerBox(sim, pb, ducked)
  obstacleBox(o, ob)
  if (pb.x1 <= ob.x0 || pb.x0 >= ob.x1) return false
  if (pb.y1 <= ob.y0 || pb.y0 >= ob.y1) return false
  // obstacle z-range over the step vs the player's z-range [-halfDepth, halfDepth] (ahead is measured toward -z)
  const lo = Math.min(ahead, prevAhead) + ob.dz0
  const hi = Math.max(ahead, prevAhead) + ob.dz1
  return hi > -pb.z1 && lo < -pb.z0
}

/** Gap in metres between her body box and an obstacle's box (0 when they overlap in both directions: that is a hit). */
export function clearance(sim, o, ducked = sim.duck > 0 && sim.grounded) {
  playerBox(sim, pb, ducked)
  obstacleBox(o, ob)
  const gx = Math.max(ob.x0 - pb.x1, pb.x0 - ob.x1, 0)
  const gy = Math.max(ob.y0 - pb.y1, pb.y0 - ob.y1, 0)
  return Math.hypot(gx, gy)
}

/** Would standing up right now put her head into an obstacle? (keeps her crouched under an arch) */
function standBlocked(sim) {
  for (const o of sim.obstacles) {
    if (!o.active) continue
    if (hits(sim, o, o.dist - sim.dist, o.dist - sim.dist, false)) return true
  }
  return false
}

// ---- spawner -----------------------------------------------------------------
const difficulty = (sim) => Math.min(1, sim.time / ((sim.world.difficultySeconds ?? DIFFICULTY_SECONDS) * modeOf(sim.difficulty).ramp))
const speedAt = (sim, pos) => Math.min(RUN.maxSpeed, sim.speed + (RUN.accel * Math.max(0, pos - sim.dist)) / Math.max(sim.speed, 1))

/** How far a cracking ice patch has broken open: 0 = cracked but solid, 1 = open water (breakFrom -> breakTo metres ahead). */
export function holeOpen(ahead) {
  const t = Math.min(1, Math.max(0, (HOLE.breakFrom - ahead) / (HOLE.breakFrom - HOLE.breakTo)))
  return t * t * (3 - 2 * t)
}

/** Fall progress of a crystal shard: 0 until it is dropFrom metres ahead, 1 once it has landed (landAt metres ahead). */
export function shardFall(ahead) {
  return Math.min(1, Math.max(0, (SHARD.dropFrom - ahead) / (SHARD.dropFrom - SHARD.landAt)))
}

/** x of a lunging wolf: waits beside the trail, runs into its lane between WOLF.lungeFrom and WOLF.lungeTo metres ahead. */
export function wolfProgress(ahead) {
  const t = Math.min(1, Math.max(0, (WOLF.lungeFrom - ahead) / (WOLF.lungeFrom - WOLF.lungeTo)))
  return t * t * (3 - 2 * t)
}
export const wolfX = (o, ahead) => { const a = o.side * WOLF.sideX; return a + (LANES[o.lane] - a) * wolfProgress(ahead) }

function place(sim, row, at) {
  const slots = row.kind === 'wall' || row.kind === 'wolf' || row.kind === 'shard' || row.kind === 'hole' ? row.lanes : [1]
  for (const lane of slots) {
    const o = sim.obstacles.find((q) => !q.active)
    if (!o) return
    o.active = true; o.kind = row.kind; o.id = sim.nextId++
    o.lane = lane; o.side = lane === 0 ? -1 : lane === 2 ? 1 : (row.side ?? 1) // each wolf comes from its nearer edge
    o.x = row.kind === 'wall' || row.kind === 'shard' || row.kind === 'hole' ? LANES[lane] : row.kind === 'wolf' ? o.side * WOLF.sideX : 0
    o.dist = at
    o.row = sim.gen.n
    o.passed = false
    o.variant = null; o.landed = true; o.tele = -1; o.bridged = false; o.bridgeT = 0 // spiral hazards (7.4): see pickVariant
    pickVariant(sim, row, o, at)
    o.ghost = false // set once Glacial Rush, a broken shield or the grace time let her through it: it can no longer hit her
  }
}

/**
 * Spiral hazards (7.4): a single-lane wall may be a falling ice boulder, and on a sharp bend a ridge row may be a crevasse. Only the
 * variant is chosen here: the row, its lane and its place are exactly what the generator picked, so every fairness rule still holds.
 * Uses its own random stream (sim.hz), drawn only for eligible rows, so the same seed gives the same hazards on every run.
 */
function pickVariant(sim, row, o, at) {
  if (!sim.hazards || sim.gen.n < HAZARD.crevasse.fromRow) return
  const mode = modeOf(sim.difficulty).hazard // easy: fewer, hard: more
  if (row.kind === 'wall' && row.lanes.length === 1 && sim.gen.n >= HAZARD.boulder.fromRow) {
    if (sim.hz.rand() < HAZARD.boulder.share * mode) { o.variant = 'boulder'; o.landed = false }
  } else if (row.kind === 'ridge' && Math.abs(curvatureAtDist(sim.world, at, sim.endless)) >= HAZARD.crevasse.minCurvature) {
    if (sim.hz.rand() < HAZARD.crevasse.share * mode) o.variant = 'crevasse'
  }
}

function putOrb(sim, x, y, dist) {
  const o = sim.orbs.find((q) => !q.active)
  if (!o) return false
  Object.assign(o, { active: true, taken: false, takenT: 0, x, y, dist, id: sim.nextId++ })
  sim.orbsSeen++
  return true
}

/**
 * Orbs for the gap between two obstacle rows: a ground line in a lane that is open in both rows (so collecting it
 * never asks for anything the rows do not already ask for), and a jump arc over every fallen pine. Orbs stay at least
 * 3.2 m away from any row, so they never overlap an obstacle.
 */
function placeOrbs(sim, prevRow, prevPos, row, pos) {
  const r = sim.rand
  const from = prevPos + 3.2
  const to = pos - 3.2
  if (to - from >= (3 - 1) * ORBS.spacing && r() < ORBS.chance) {
    const both = prevRow ? openLanes(prevRow).filter((l) => openLanes(row).includes(l)) : openLanes(row) // the first line also avoids the first wall's lane
    const lanes = both.length ? both : openLanes(row)
    const lane = lanes[Math.floor(r() * lanes.length)]
    const n = Math.min(5, Math.floor((to - from) / ORBS.spacing) + 1)
    const start = from + (to - from - (n - 1) * ORBS.spacing) / 2
    for (let i = 0; i < n; i++) putOrb(sim, LANES[lane], ORBS.groundY, start + i * ORBS.spacing)
  }
  if (row.kind === 'ridge') for (const d of [-1.6, 0, 1.6]) putOrb(sim, LANES[1], ORBS.arcY, pos + d)
  if (row.kind === 'hole') for (const lane of row.lanes) for (const d of [-1.2, 0, 1.2]) putOrb(sim, LANES[lane], ORBS.arcY, pos + d) // a jump over the hole collects them
}

/**
 * One power-up orb about every 220-320 m, in the gap between two obstacle rows and in a lane that is open in both rows, so it never asks
 * for anything the rows do not already ask for. Where a pattern leaves a single open lane (two walls side by side, a zig-zag) the orb
 * sits in that narrow corridor: the riskier line. Standard orbs it would overlap are dropped. Uses its own random stream (sim.powerGen).
 */
function placePower(sim, prevRow, prevPos, row, pos) {
  const pg = sim.powerGen
  if (!sim.powerups || pos < pg.nextAt || pos - prevPos < POWER.minRoom) return
  const slot = sim.powerOrbs.find((q) => !q.active)
  if (!slot) return
  const both = prevRow ? openLanes(prevRow).filter((l) => openLanes(row).includes(l)) : openLanes(row)
  const lanes = both.length ? both : openLanes(row)
  const type = pickType(pg.rand(), pg.last)
  const lane = lanes[Math.floor(pg.rand() * lanes.length)]
  const dist = prevPos + (pos - prevPos) / 2
  Object.assign(slot, { active: true, taken: false, takenT: 0, type, x: LANES[lane], y: ORBS.groundY, dist, id: pg.n++ })
  for (const o of sim.orbs) if (o.active && !o.taken && o.x === slot.x && Math.abs(o.dist - dist) < 1.6) { o.active = false; sim.orbsSeen-- }
  pg.last = type
  pg.nextAt = dist + nextPowerGap(pg.rand())
}

function fillObstacles(sim) {
  const g = sim.gen
  const limit = sim.endless ? Infinity : sim.world.finishDistance - LEVEL.clearance // nothing is placed closer to the finish line than this (Endless has none)
  while (g.lastPos - sim.dist < RUN.spawnAhead && !g.done) {
    const rows = nextPattern(g, sim.rand, difficulty(sim), weightsFor(sim.world.patternWeights, sim.difficulty), modeOf(sim.difficulty).gap)
    for (const { row, gap } of rows) {
      const prevRow = g.lastRow
      const prevPos = g.lastPos
      let pos = prevPos + gap * speedAt(sim, prevPos)
      if (sim.world.gust) pos = avoidGust(pos, sim.world.gust) // no row near a gust line: the shove can never push her into trouble
      if (pos > limit) { g.done = true; break } // the rest of the level is a clean run-in
      g.lastPos = pos
      place(sim, row, g.lastPos)
      placeOrbs(sim, prevRow, prevPos, row, g.lastPos)
      placePower(sim, prevRow, prevPos, row, g.lastPos)
      g.history.push(sig(row)); if (g.history.length > 8) g.history.shift()
      g.lastRow = row
      g.n++
    }
  }
}

// ---- stepping ----------------------------------------------------------------
const easeOut = (t) => 1 - (1 - t) * (1 - t) * (1 - t)

function stepPlayer(sim, dt) {
  // lane glide: ease-out cubic (responsive start, settles with no overshoot)
  const prevX = sim.x
  if (sim.laneT < 1) {
    sim.laneT = Math.min(1, sim.laneT + dt / PLAYER.laneTime)
    sim.x = sim.laneFrom + (LANES[sim.lane] - sim.laneFrom) * easeOut(sim.laneT) + sim.lateral
  } else {
    sim.x = LANES[sim.lane] + sim.lateral // lateral = 0 unless the bend or the wind is pushing her (hazards.js)
  }
  sim.vx = (sim.x - prevX) / dt
  if (sim.queued) {
    sim.queued.ttl -= dt
    if (sim.queued.ttl <= 0) sim.queued = null
    else if (sim.laneT >= 0.5) { const q = sim.queued.dir; sim.queued = null; command(sim, q < 0 ? 'left' : 'right', true) }
  }
  // vertical
  if (!sim.grounded) {
    sim.vy -= (sim.vy > 0 ? PLAYER.gravityUp : PLAYER.gravityDown) * dt
    sim.y += sim.vy * dt
    sim.airT += dt
    sim.airP = Math.min(1, sim.airT / sim.airTotal)
    if (sim.y <= 0) {
      sim.y = 0; sim.vy = 0; sim.grounded = true; sim.airP = 0; sim.landT = PLAYER.landTime
      emit(sim, 'land')
      if (sim.jumpBuf > 0) { sim.jumpBuf = 0; launch(sim) }
    }
  }
  if (sim.jumpBuf > 0) sim.jumpBuf = Math.max(0, sim.jumpBuf - dt)
  if (sim.duck > 0) {
    sim.duck = Math.max(0, sim.duck - dt)
    if (sim.duck === 0 && standBlocked(sim)) sim.duck = 0.04 // never stand up into an arch
  }
  sim.duckT += ((sim.duck > 0 && sim.grounded ? 1 : 0) - sim.duckT) * Math.min(1, dt * (sim.duck > 0 ? 24 : 14))
  if (sim.landT > 0) sim.landT = Math.max(0, sim.landT - dt)
  sim.anim = !sim.grounded ? 'air' : sim.duck > 0 ? 'duck' : sim.landT > 0 ? 'land' : 'run'
}

/** Per-run tallies for the missions (missions.js): counted inside the fixed step, so a bot run always produces the same numbers. */
export const freshStats = () => ({ rushSmashes: 0, shieldBlocks: 0, nearMisses: 0 })

const ob2 = {}
/** Orbs are swept in z like obstacles; the body box (standing or ducked, in the air or not) must touch the orb's box. */
function collectOrbs(sim, move) {
  playerBox(sim, ob2)
  for (const o of sim.orbs) {
    if (!o.active) continue
    const ahead = o.dist - sim.dist
    if (o.taken) { o.takenT += STEP; if (o.takenT >= ORBS.popTime) o.active = false; continue }
    if (ahead < -RUN.despawnBehind) { o.active = false; sim.orbsMissed++; continue }
    if (ob2.x1 <= o.x - ORBS.radius || ob2.x0 >= o.x + ORBS.radius) continue
    if (ob2.y1 <= o.y - ORBS.radius || ob2.y0 >= o.y + ORBS.radius) continue
    const lo = ahead - ORBS.radius
    const hi = ahead + move + ORBS.radius
    if (hi > -ob2.z1 && lo < -ob2.z0) { o.taken = true; o.takenT = 0; sim.orbCount++; sim.orbPoints += sim.scoreMultiplier; emit(sim, 'orb'); fx(sim, 'orb', o.x, o.y, ahead) }
  }
}

// ---- power-ups (power.js) ------------------------------------------------------
function activate(sim, type) {
  const a = sim.activePowerUps
  // Picking up the same type again refreshes it to its full time (it does not add); different types run side by side. The shield is one charge.
  if (type === 'magnet') a.magnetTimeRemaining = POWER.magnet.seconds
  else if (type === 'shield') a.shieldActive = true
  else if (type === 'rush') a.rushTimeRemaining = POWER.rush.seconds
  else if (type === 'aurora') { a.multiplierTimeRemaining = POWER.aurora.seconds; sim.scoreMultiplier = POWER.aurora.multiplier }
  sim.powerCount++
  emit(sim, `power:${type}`)
}

const POWER_POP = 0.3 // a collected power-up orb swells and fades over this long
function collectPower(sim, move) {
  playerBox(sim, ob2)
  for (const p of sim.powerOrbs) {
    if (!p.active) continue
    const ahead = p.dist - sim.dist
    if (p.taken) { p.takenT += STEP; if (p.takenT >= POWER_POP) p.active = false; continue }
    if (ahead < -RUN.despawnBehind) { p.active = false; continue }
    if (ob2.x1 <= p.x - POWER.radius || ob2.x0 >= p.x + POWER.radius) continue
    if (ob2.y1 <= p.y - POWER.radius || ob2.y0 >= p.y + POWER.radius) continue
    if (ahead + move + POWER.radius > -ob2.z1 && ahead - POWER.radius < -ob2.z0) { p.taken = true; p.takenT = 0; activate(sim, p.type); fx(sim, 'power', p.x, p.y, ahead, p.type) }
  }
}

/** Timers count down in sim time (fixed steps, so a pause or a slow frame never stretches them); effects end cleanly at 0. */
function tickPower(sim, dt) {
  const a = sim.activePowerUps
  if (a.magnetTimeRemaining > 0) { a.magnetTimeRemaining = Math.max(0, a.magnetTimeRemaining - dt); if (a.magnetTimeRemaining === 0) emit(sim, 'powerEnd') }
  if (a.multiplierTimeRemaining > 0) { a.multiplierTimeRemaining = Math.max(0, a.multiplierTimeRemaining - dt); if (a.multiplierTimeRemaining === 0) { sim.scoreMultiplier = 1; emit(sim, 'powerEnd') } }
  if (a.rushTimeRemaining > 0) {
    a.rushTimeRemaining = Math.max(0, a.rushTimeRemaining - dt)
    if (a.rushTimeRemaining === 0) { sim.invulnTime = Math.max(sim.invulnTime, POWER.rush.graceAfter); emit(sim, 'powerEnd') } // a short grace so nothing is waiting the instant the rush ends
  }
  if (sim.invulnTime > 0) sim.invulnTime = Math.max(0, sim.invulnTime - dt)
  if (sim.shieldBreakT >= 0) sim.shieldBreakT = sim.shieldBreakT > 1 ? -1 : sim.shieldBreakT + dt
  const target = a.rushTimeRemaining > 0 ? POWER.rush.speed : 1
  sim.boost += (target - sim.boost) * (1 - Math.exp(-dt * POWER.rush.ease))
  if (Math.abs(sim.boost - target) < 0.002) sim.boost = target
}

/** Magnet: standard orbs inside the radius glide toward Aisha's body (an exponential lerp, stronger the closer they are). Power-up orbs are not pulled. */
function pullOrbs(sim, dt) {
  const py = sim.y + 0.9
  for (const o of sim.orbs) {
    if (!o.active || o.taken) continue
    const ahead = o.dist - sim.dist
    const d = Math.hypot(o.x - sim.x, o.y - py, ahead)
    if (d >= POWER.magnet.radius) continue
    const k = 1 - Math.exp(-dt * POWER.magnet.pull * (1 + (POWER.magnet.radius - d) / POWER.magnet.radius))
    o.x += (sim.x - o.x) * k; o.y += (py - o.y) * k; o.dist += (sim.dist - o.dist) * k
  }
}

/** The bend carries her outward and a gust pushes her sideways; both are small, smooth and capped, so a neighbouring lane is never reached. */
function tickHazards(sim, dt) {
  if (!sim.hazards) return
  const H = HAZARD.wind
  const rush = sim.activePowerUps.rushTimeRemaining > 0
  // centrifugal drift
  const kappa = curvatureAtDist(sim.world, sim.dist, sim.endless)
  sim.drift += (driftTarget(kappa, sim.speed * sim.boost) - sim.drift) * (1 - Math.exp(-dt * HAZARD.drift.ease))
  // wind: warned for H.warn s, blows for H.blow s, then the next one is drawn
  const w = sim.wind
  if (w.t < 0 && sim.time >= w.next) { w.t = 0; w.dir = sim.hz.windRand() < 0.5 ? -1 : 1; w.next = sim.time + nextWindGap(sim.hz.windRand()); emit(sim, 'windWarn') }
  else if (w.t >= 0) { w.t += dt; if (w.t >= H.warn + H.blow) { w.t = -1 } }
  let force = 0
  const blowT = w.t - H.warn
  if (w.t >= 0 && blowT >= 0 && !rush) { // Glacial Rush ignores the wind
    force = w.dir * H.force * windEnvelope(blowT / H.blow)
    if (sim.steerT > 0 && sim.steerDir === -w.dir) force *= H.steered // steering against it takes most of it away
  }
  if (sim.steerT > 0) sim.steerT = Math.max(0, sim.steerT - dt)
  sim.windForce = force
  sim.windOffset = Math.max(-H.max, Math.min(H.max, sim.windOffset + (force - sim.windOffset * H.relax) * dt))
  sim.lateral = sim.drift + sim.windOffset
}

function stepOnce(sim, dt) {
  sim.time += dt
  tickPower(sim, dt)
  tickHazards(sim, dt)
  stepWeather(sim, sim.wx.rand, dt)
  sim.speed = Math.min(RUN.maxSpeed, sim.speed + RUN.accel * dt)
  const move = sim.speed * sim.boost * dt // sim.boost is 1 except during Glacial Rush
  sim.dist += move
  stepPlayer(sim, dt)
  if (sim.world.gust) { // aurora gusts: crossing a gust line shoves her one lane (a gust blows once; at an edge lane it has nothing to push)
    sim.nextGust = Math.max(sim.nextGust, 0)
    for (let g = gustAt(sim.nextGust, sim.world.gust); g.at <= sim.dist; g = gustAt(sim.nextGust, sim.world.gust)) {
      sim.nextGust++
      const to = sim.lane + g.dir
      if (to >= 0 && to <= 2) { sim.laneFrom = sim.x - sim.lateral; sim.lane = to; sim.laneT = 0; sim.queued = null }
      emit(sim, 'gust')
      sim.tally.lastGust = sim.dist
    }
  }
  if (sim.world.mist) { // the mist is a function of the distance run; the fog (and what the bot can see) follows it
    sim.mist = mistAt(sim.dist, sim.world.mist)
    sim.vision = visionRange(fogAt(sim.mist, sim.world.fog, sim.world.mist))
  }
  fillObstacles(sim)
  if (sim.activePowerUps.magnetTimeRemaining > 0) pullOrbs(sim, dt)
  collectOrbs(sim, move)
  collectPower(sim, move)
  const ducked = sim.duck > 0 && sim.grounded
  for (const o of sim.obstacles) {
    if (!o.active) continue
    const prev = o.dist - (sim.dist - move)
    const ahead = o.dist - sim.dist
    if (ahead < -RUN.despawnBehind) { o.active = false; continue }
    if (o.kind === 'wolf') o.x = wolfX(o, ahead) // the collider follows the visible wolf
    if (o.variant === 'boulder' && !o.landed) { // its shadow shows for HAZARD.boulder.telegraph s, then it lands a little before she reaches it: until then nothing can touch her
      const B = HAZARD.boulder
      if (o.tele < 0 && ahead <= sim.speed * sim.boost * (B.telegraph + B.landLead)) { o.tele = 0; emit(sim, 'boulderWarn') }
      if (o.tele >= 0) {
        o.tele += dt
        if (o.tele >= B.telegraph || ahead < 4) { o.landed = true; o.tele = B.telegraph; emit(sim, 'boulderLand'); fx(sim, 'boulder', o.x, 0, ahead) }
      }
    }
    if (o.variant === 'crevasse') { // Glacial Rush lays an icy bridge over a crevasse that is coming up, and it stays
      if (!o.bridged && sim.activePowerUps.rushTimeRemaining > 0 && ahead <= HAZARD.crevasse.bridgeAhead && ahead > -2) { o.bridged = true; emit(sim, 'bridge'); fx(sim, 'bridge', o.x, 0, ahead) }
      if (o.bridged && o.bridgeT < 1) o.bridgeT = Math.min(1, o.bridgeT + dt / HAZARD.crevasse.bridgeTime)
    }
    if ((o.variant !== 'boulder' || o.landed) && hits(sim, o, prev, ahead, ducked)) {
      if (o.ghost || o.bridged) continue
      const a = sim.activePowerUps
      if (a.rushTimeRemaining > 0 && o.kind !== 'hole') { // Glacial Rush smashes through: the obstacle is destroyed, the run goes on (a hole is simply glided over)
        fx(sim, 'smash', o.x, 0.9, ahead, o.variant ?? o.kind); emit(sim, 'smash'); sim.stats.rushSmashes++; o.active = false; continue
      }
      if (a.rushTimeRemaining > 0 || sim.invulnTime > 0) { o.passed = true; o.ghost = true; continue } // invulnerable: it touches nothing and counts as neither passed nor a near miss
      if (a.shieldActive) { // the shield takes the hit: it shatters, then half a second of invulnerability
        a.shieldActive = false; sim.invulnTime = POWER.shield.grace; sim.shieldBreakT = 0; o.passed = true; o.ghost = true
        emit(sim, 'shieldBreak'); sim.stats.shieldBlocks++; fx(sim, 'shield', sim.x, sim.y + 0.9, 0, 'shield')
        continue
      }
      sim.phase = 'gameover'; sim.anim = 'hurt'; sim.hit = { id: o.id, kind: o.kind, variant: o.variant, x: o.x, dist: o.dist }
      sim.hitT = 0; sim.vx = 0
      emit(sim, 'hit')
      return
    }
    if (!o.passed && ahead <= 0) { // the obstacle is level with her and did not touch her: how close was it?
      o.passed = true
      const close = clearance(sim, o, ducked) < NEAR_MISS
      if (close) { emit(sim, 'nearMiss'); sim.stats.nearMisses++ }
      // per-run tallies for the world challenges (challenges.js): counted at the moment an obstacle is level with her and has not hit her
      sim.tally.passed[o.kind] = (sim.tally.passed[o.kind] ?? 0) + 1
      if (close) { sim.tally.close[o.kind] = (sim.tally.close[o.kind] ?? 0) + 1; if (sim.mist > 0.9) sim.tally.closeInMist++; if (sim.dist - sim.tally.lastGust < 30) sim.tally.closeAfterGust++ }
      if (o.kind === 'hole' && sim.y > 0.25) sim.tally.holesJumped++ // she was in the air over the hole
    }
  }
  if (!sim.endless && sim.dist >= sim.world.finishDistance) {
    sim.phase = 'complete'; sim.anim = 'run'; sim.doneT = 0; sim.queued = null
    sim.stars = starsFor(sim.orbCount, sim.orbsSeen)
    emit(sim, 'complete')
  }
}

/** Advance by `dt` seconds of real time using fixed sub-steps. */
export function update(sim, dt) {
  if (sim.paused) return
  if (sim.phase === 'running') {
    sim.acc = (sim.acc ?? 0) + Math.min(dt, 0.05)
    while (sim.acc >= STEP && sim.phase === 'running') { if (sim.driver) sim.driver(sim); stepOnce(sim, STEP); sim.acc -= STEP }
  } else if (sim.phase === 'complete') {
    // coast to a stop past the line, then celebrate (the world keeps scrolling while she slows; nothing is left to hit)
    const d = Math.min(dt, 0.05)
    sim.doneT += d
    sim.speed = Math.max(0, sim.speed - LEVEL.stopDecel * d)
    sim.dist += sim.speed * d
    if (!sim.grounded) { sim.vy -= PLAYER.gravityDown * d; sim.y = Math.max(0, sim.y + sim.vy * d); if (sim.y === 0) { sim.grounded = true; sim.vy = 0 } }
    sim.anim = sim.speed > 2 || !sim.grounded ? 'run' : 'celebrate'
  } else if (sim.phase === 'gameover') {
    // the world stays where the collision happened; Aisha is knocked back (visual) and the speed readout winds down
    const d = Math.min(dt, 0.05)
    sim.hitT += d
    sim.knock = easeOut(Math.min(1, sim.hitT / 0.4))
    sim.speed = Math.max(0, sim.speed - 60 * d)
    if (!sim.grounded) { sim.vy -= PLAYER.gravityDown * d; sim.y = Math.max(0, sim.y + sim.vy * d); if (sim.y === 0) { sim.grounded = true; sim.vy = 0 } }
  }
}

/** Distance ahead of the runner (metres, + = in front) of an obstacle. */
export const aheadOf = (sim, o) => o.dist - sim.dist
