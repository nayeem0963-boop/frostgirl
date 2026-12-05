// Dynamic weather and lighting (7.5): the pure rules. No React, no three. The simulation owns the *state* (how far into the day-to-twilight
// cycle the run is, which weather is blowing, how bright the aurora is); the renderer (scene/Weather.jsx, scene/Aurora.jsx) only reads it
// and eases the picture toward it. Nothing here touches movement, obstacles, power-up timers or scoring: it is all cosmetic.
//
//   night     0..1   how far the light has gone from Alpine day (0) through dusk (~0.5) to twilight (1). A pure function of the run distance.
//   phase     'day' | 'dusk' | 'twilight'   (from `night`)
//   weather   'snow' (light snow, the usual) | 'squall' (a short, heavy snow squall)  scheduled from its own seeded stream
//   aurora    0..1   the northern lights in the sky: grows in the twilight, is always a little there in the aurora worlds, and an Aurora Multiplier boosts it

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v))
const smooth = (t) => { const c = clamp(t, 0, 1); return c * c * (3 - 2 * c) }

export const WEATHER = {
  seedSalt: 0x2c9277b5,
  // the cycle: a level runs from day (its first fifth) through dusk to twilight (its last fifth); Endless swings there and back every 2 x `endlessHalf` metres
  day: 0.18, twilight: 0.8, endlessHalf: 3600,
  phaseDay: 0.12, phaseTwilight: 0.62, // `night` below the first is "day", above the second "twilight"
  // snow squalls: one every 35-60 s of running (start to start), lasting 8-12 s, easing in and out
  squall: { every: [35, 60], first: [30, 50], length: [8, 12], ease: 1.2 },
  aurora: { fromNight: 0.55, full: 0.9, twilightLevel: 0.65, boost: 0.35, ease: 0.8 }, // brightness steps; the multiplier adds `boost` while scoreMultiplier > 1
}

/** How far through the cycle a run is, 0..1 (level: distance / finish distance; Endless: a triangle wave over `endlessHalf` metres, so it dusks and dawns again). */
export function cycleProgress(dist, finish, endless) {
  if (endless || !finish) { const ph = (Math.max(0, dist) / WEATHER.endlessHalf) % 2; return ph <= 1 ? ph : 2 - ph }
  return clamp(dist / finish, 0, 1)
}

/** `night` 0..1 at a cycle progress: 0 until `day`, 1 from `twilight` on, a smooth S between. */
export const nightAt = (progress) => smooth((progress - WEATHER.day) / (WEATHER.twilight - WEATHER.day))
export const phaseOf = (night) => (night < WEATHER.phaseDay ? 'day' : night < WEATHER.phaseTwilight ? 'dusk' : 'twilight')

/** Weights of the three palettes for a `night` value (they sum to 1): day -> dusk over the first half, dusk -> twilight over the second. */
export function paletteWeights(night, out = {}) {
  const n = clamp(night, 0, 1)
  out.day = n < 0.5 ? 1 - n * 2 : 0
  out.dusk = n < 0.5 ? n * 2 : 2 - n * 2
  out.twilight = n < 0.5 ? 0 : n * 2 - 1
  return out
}

// The palettes the world's own colours are blended toward (65 %: each world keeps its character). Lights keep a brightness budget so Aisha, the
// trees, the trail and the orbs stay readable in the twilight (the test pins the ratio).
export const BLEND = 0.65
export const PALETTES = {
  dusk: {
    sky: { zenith: '#3d4c92', mid: '#b97a92', horizon: '#f0b08e', sun: '#ffb36b' },
    fog: '#d3a8a6',
    light: { hemiSky: '#cfa9c8', hemiGround: '#756a8c', hemiIntensity: 1.0, ambient: '#aaa2ca', ambientIntensity: 0.28, sun: '#ffae78', sunIntensity: 1.7 },
    fogScale: { near: 0.92, far: 0.85 },
  },
  twilight: {
    sky: { zenith: '#141a4e', mid: '#2f4088', horizon: '#6f84c6', sun: '#9db4ff' },
    fog: '#4f5d9e',
    light: { hemiSky: '#92abea', hemiGround: '#4d5784', hemiIntensity: 1.05, ambient: '#8294dc', ambientIntensity: 0.4, sun: '#a9c1ff', sunIntensity: 1.25 },
    fogScale: { near: 0.85, far: 0.75 },
  },
}
/** One number for "how much light there is": the three lights added up (the sun counts 0.6: it is one direction). */
export const lightBudget = (l) => l.hemiIntensity + l.ambientIntensity + l.sunIntensity * 0.6
export const MIN_LIGHT_SHARE = 0.7 // the twilight keeps at least this share of the day's light (World 01's numbers; see tests)

/** What a squall does to the fog: it closes in a little but never below 160 m (the obstacles must stay visible), and never in front of the mist's own fog. */
export const SQUALL_FOG = { far: 0.25, min: 160 }

// ---- the state --------------------------------------------------------------------------------------------------------------------
export const randIn = (r, [a, b]) => a + r * (b - a)

/** The weather and lighting state of a fresh run (its own random stream, seeded from the run's seed). */
export function freshWeather(rand) {
  const S = WEATHER.squall
  return { type: 'snow', timer: randIn(rand(), S.first) }
}

/**
 * Advance the state by dt seconds (fixed steps). `s` is the sim: it reads dist, world, endless, scoreMultiplier, and writes
 * lightingT, lightingPhase, weatherType, weatherTimer, squall, auroraIntensity. `rand` is the weather stream.
 */
export function stepWeather(s, rand, dt) {
  const night = nightAt(cycleProgress(s.dist, s.world?.finishDistance, s.endless))
  s.lightingT = night
  s.lightingPhase = phaseOf(night)
  // squalls: a light snow for a while, then a squall, then light snow again
  s.weatherTimer -= dt
  if (s.weatherTimer <= 0) {
    if (s.weatherType === 'snow') { s.weatherType = 'squall'; s.weatherTimer = randIn(rand(), WEATHER.squall.length) }
    else { s.weatherType = 'snow'; s.weatherTimer = randIn(rand(), WEATHER.squall.every) - WEATHER.squall.length[1] } // start to start: 35-60 s
    if (s.weatherTimer < 5) s.weatherTimer = 5
  }
  s.squall += ((s.weatherType === 'squall' ? 1 : 0) - s.squall) * (1 - Math.exp(-dt * WEATHER.squall.ease))
  // aurora: the twilight sky, the world's own glow, a boost while the Aurora Multiplier runs; eased
  const A = WEATHER.aurora
  const base = s.world?.aurora ?? 0
  const sky = smooth((night - A.fromNight) / (A.full - A.fromNight)) * A.twilightLevel
  const target = clamp(Math.max(base, sky) + (s.scoreMultiplier > 1 ? A.boost : 0), 0, 1)
  s.auroraIntensity += (target - s.auroraIntensity) * (1 - Math.exp(-dt * A.ease))
}

/** The visual snow parameters for a state, with the Reduce motion setting. density: share of the pooled flakes drawn (0..1); fall and drift multiply the base speeds; size multiplies the flake size. */
export function snowParams(s, reduce = false, out = {}) {
  const sq = s.squall * (reduce ? 0.4 : 1) // Reduce motion: a squall is only a little heavier than light snow
  const wind = s.wind && s.wind.t >= 0 ? (s.windForce ?? 0) : 0 // a wind gust (7.4) leans the snow the way it blows
  out.density = clamp((0.62 + 0.38 * sq) * (reduce ? 0.6 : 1), 0, 1)
  out.fall = (1 + 1.6 * sq) * (reduce ? 0.45 : 1)
  out.drift = (1 + 3 * sq) * (reduce ? 0.45 : 1) + wind * (reduce ? 1.5 : 4)
  out.size = 1 + 0.6 * sq
  return out
}

/** Aurora brightness actually drawn (Reduce motion: dimmer, and the renderer holds the pattern still). */
export const auroraShown = (s, reduce = false) => s.auroraIntensity * (reduce ? 0.6 : 1)

/** Squall-adjusted fog distances (the base is the world's, already blended toward twilight). */
export function squallFog(near, far, squall) {
  return { near, far: Math.max(SQUALL_FOG.min, far * (1 - SQUALL_FOG.far * squall)) }
}
