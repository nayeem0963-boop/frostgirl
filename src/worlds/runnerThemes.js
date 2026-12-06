// Per-world data for the Frost runner. PURE data (no three.js, no import.meta) so the simulation and its tests can read it.
// World 01 (Frozen Kingdom) reproduces the runner's original look and generator EXACTLY: tests/worlds.test.js pins it.
//
//   sky / fog / light   what Scene renders (see src/runner/RunnerGame.jsx and the shared Sky)
//   snow                snowfall tint and flake counts (desktop / phone)
//   ground / trail      canvas-texture colours of the powder beside the trail and of the packed trail with its lane rails
//   backdrop            null = the 3D mountain massif (World 1); {crop} = the world's painting (its top part) as the horizon
//   patternWeights      multipliers (default 1) per obstacle pattern, see PATTERNS in src/runner/sim/patterns.js
//   finishDistance      metres to finish the level; difficultySeconds: run time until the generator is at full difficulty

export const PATTERN_IDS = ['wall1', 'wall2', 'ridge', 'arch', 'slalom', 'wallRidge', 'archWall', 'zigzag', 'wolf', 'wolfWall', 'wolfPair', 'shard', 'shardWall', 'shardPair', 'hole', 'holeWall', 'holePair']
// `hazards`: signature hazards a world turns on (each needs its pattern weights too, see sim/patterns.js `opt`)

const WORLD_1 = {
  sky: { zenith: '#5b82b4', mid: '#9db7d4', horizon: '#dde5ee', sun: '#fff1d6' },
  fog: { color: '#c9d6e3', near: 70, far: 520 },
  light: { hemiSky: '#c4d8f0', hemiGround: '#7d8796', hemiIntensity: 1.15, ambient: '#b8c8e0', ambientIntensity: 0.15, sun: '#fff2de', sunIntensity: 2.5 },
  snow: { color: '#ffffff', count: { high: 1100, low: 500 } },
  ground: { base: '#f2f6fb', speck: [170, 195, 225], spread: [50, 40, 25] },
  trail: { base: '#d3e1f0', speck: [150, 175, 205], spread: [40, 35, 30], shade: [120, 160, 205], divider: [70, 130, 205], rail: [55, 115, 200] },
  backdrop: null,
  spiral: null, // the trail curves like a spiral up the mountain: { turn, wobble, rise, hills } (see runner/bend.js); null = straight
  hazards: {},
  aurora: 0, // the northern lights always glowing in the sky, 0..1 (7.5; the sky gets them in the twilight anyway)
  gust: null, // World 06: { startAt, period, jitter } (see sim/gust.js)
  mist: null, // World 05: { startAt, period, length, ramp, near, far, color } (see sim/mist.js)
  // The world's mood (7.7), all of it looks only: `tagline` shown on the start screen; `tint` {color, amount} the scenery's accent (trees pick it up);
  // `snow` multipliers on the fall speed / sideways drift / flake size / flake count; `motes` ambient glints in the air {color, kind: 'drift'|'rise'|'twinkle', rate per second}.
  mood: { tagline: 'Run the snowy trail with Aisha', tint: { color: '#ffffff', amount: 0 }, snow: { fall: 1, drift: 1, size: 1, density: 1 }, motes: null },
  patternWeights: {},
  finishDistance: 1500,
  difficultySeconds: 150,
}

const world = (over) => ({
  ...WORLD_1,
  ...over,
  sky: { ...WORLD_1.sky, ...over.sky },
  fog: { ...WORLD_1.fog, ...over.fog },
  light: { ...WORLD_1.light, ...over.light },
  snow: { ...WORLD_1.snow, ...over.snow },
  ground: { ...WORLD_1.ground, ...over.ground },
  trail: { ...WORLD_1.trail, ...over.trail },
  mood: { ...WORLD_1.mood, ...over.mood, snow: { ...WORLD_1.mood.snow, ...over.mood?.snow } },
})

export const runnerThemes = {
  '01': { ...WORLD_1, spiral: { turn: 0.0022, wobble: 0.35, rise: 0.012, hills: 0.4 } }, // the Frozen Kingdom: a gentle bend and a slow climb
  // Whispering Ice Forest: teal dusk, dense groves -> more slaloms
  '02': world({
    sky: { zenith: '#4d8b9c', mid: '#8cc0cc', horizon: '#d6ecee', sun: '#fff0d8' },
    fog: { color: '#bcdadd' },
    light: { hemiSky: '#b6dce2', hemiGround: '#6f8a8c', ambient: '#a8d0d4', sun: '#fff0d8' },
    snow: { color: '#f2ffff' },
    ground: { base: '#eaf7f5', speck: [160, 205, 210] },
    trail: { base: '#c9e4e4', speck: [140, 185, 190], shade: [100, 160, 165], divider: [50, 140, 150], rail: [35, 125, 140] },
    backdrop: { crop: 0.42 },
    hazards: { wolf: true }, // the wolf waits at the trail's edge, then lunges into a lane (wolf.glb)
    patternWeights: { slalom: 1.5, wall2: 1.25, wolf: 1.6, wolfWall: 1.0, wolfPair: 0.8 },
    mood: { tagline: 'Teal groves and drifting glimmers', tint: { color: '#6fd1bf', amount: 0.4 }, snow: { fall: 0.85, drift: 0.8, size: 1.1, density: 1.15 }, motes: { color: '#a8f0e0', kind: 'drift', rate: 5 } },
    finishDistance: 1500,
  }),
  // Crystal Mountains: violet-blue, big drops -> ridges and arches
  '03': world({
    sky: { zenith: '#6a7cc0', mid: '#a5b3e1', horizon: '#e4eaf9', sun: '#f6f0ff' },
    fog: { color: '#c8d2ee' },
    light: { hemiSky: '#c0cdf0', hemiGround: '#7b84a0', ambient: '#b4bfe6', sun: '#f4f0ff' },
    snow: { color: '#f6f8ff' },
    ground: { base: '#eef3ff', speck: [175, 190, 235] },
    trail: { base: '#d2dcf2', speck: [155, 170, 215], shade: [125, 140, 210], divider: [90, 105, 200], rail: [75, 90, 190] },
    backdrop: { crop: 0.42 },
    hazards: { shard: true }, // crystal spires fall into lanes (a marker shows the lane first)
    patternWeights: { ridge: 1.4, archWall: 1.3, shard: 1.6, shardWall: 1.0, shardPair: 0.8 },
    spiral: { turn: 0.0065, wobble: 0.4, rise: 0.02, hills: 0.7 }, // the spiral mountain trail from the original Frost Girl: a steady bend and a real climb
    mood: { tagline: 'Violet peaks and glinting crystal', tint: { color: '#a8b0ff', amount: 0.35 }, snow: { fall: 1, drift: 0.7, size: 0.9, density: 0.9 }, motes: { color: '#e4e8ff', kind: 'twinkle', rate: 4 } },
    finishDistance: 1600,
  }),
  // Frozen Ocean: glassy cyan, wide open -> arches and wall+ridge
  '04': world({
    sky: { zenith: '#3f86ad', mid: '#86bcd6', horizon: '#d3eaf3', sun: '#f4fbff' },
    fog: { color: '#b6d9e7' },
    light: { hemiSky: '#aadbea', hemiGround: '#67868f', ambient: '#9fcfdf', sun: '#f4fbff' },
    snow: { color: '#f4ffff' },
    ground: { base: '#e7f6fb', speck: [150, 200, 220] },
    trail: { base: '#c4e3ee', speck: [130, 180, 200], shade: [90, 160, 190], divider: [40, 140, 190], rail: [20, 125, 185] },
    backdrop: { crop: 0.42 },
    hazards: { hole: true }, // the ice cracks and breaks open into water: dodge it or jump it
    patternWeights: { arch: 1.4, wallRidge: 1.3, hole: 1.8, holeWall: 1.0, holePair: 0.7 },
    mood: { tagline: 'Glassy ice under a wide sky', tint: { color: '#86e0ff', amount: 0.35 }, snow: { fall: 1.1, drift: 1.5, size: 0.9, density: 0.9 }, motes: { color: '#d8f6ff', kind: 'rise', rate: 3 } },
    finishDistance: 1700,
  }),
  // Frosted Dream Desert: rose and peach drifts -> long gaps, ridges
  '05': world({
    sky: { zenith: '#b98ab2', mid: '#e3b9cf', horizon: '#fbe7e1', sun: '#fff0e6' },
    fog: { color: '#efd4da' },
    light: { hemiSky: '#f0cfe0', hemiGround: '#92788c', ambient: '#e6c4d8', sun: '#fff0e2' },
    snow: { color: '#fff8f5' },
    ground: { base: '#fff4f1', speck: [225, 190, 205] },
    trail: { base: '#efd6df', speck: [210, 170, 190], shade: [200, 140, 175], divider: [190, 100, 160], rail: [175, 80, 150] },
    backdrop: { crop: 0.42 },
    hazards: { mist: true }, // banks of dream mist roll in: the fog closes to 10-50 m, so obstacles show late
    mist: { startAt: 160, period: 340, length: 130, ramp: 30, near: 10, far: 50, color: '#f7e4ee' }, // banks at 160-290, 500-630 ... 1520-1650 m: the last 150 m before the finish are clear
    patternWeights: { ridge: 1.5, wall1: 1.2 },
    mood: { tagline: 'Rose drifts and dream mist', tint: { color: '#ffb0cc', amount: 0.45 }, snow: { fall: 0.7, drift: 1.2, size: 1.25, density: 0.8 }, motes: { color: '#ffc9dc', kind: 'drift', rate: 5 } },
    finishDistance: 1800,
  }),
  // Sky of Aurora: indigo night, dimmer sun -> zigzags
  '06': world({
    sky: { zenith: '#43458f', mid: '#7e86cb', horizon: '#c8d6f4', sun: '#d6e4ff' },
    fog: { color: '#9ea8d9' },
    light: { hemiSky: '#9aa8e0', hemiGround: '#5a6290', hemiIntensity: 1.05, ambient: '#8c98d6', sun: '#d6e4ff', sunIntensity: 2.1 },
    snow: { color: '#eef2ff' },
    ground: { base: '#e9eeff', speck: [150, 165, 225] },
    trail: { base: '#c6d0f0', speck: [130, 145, 205], shade: [100, 115, 200], divider: [70, 95, 210], rail: [55, 80, 205] },
    backdrop: { crop: 0.42 },
    hazards: { gust: true }, // aurora gusts shove Aisha one lane at marked lines
    aurora: 0.4,
    gust: { startAt: 150, period: 200, jitter: 40 }, // gust 0 near 150-190 m, then every ~200 m; the last well before the finish
    patternWeights: { zigzag: 1.6, slalom: 1.2 },
    mood: { tagline: 'Indigo night and aurora gusts', tint: { color: '#9aa4ff', amount: 0.4 }, snow: { fall: 0.8, drift: 1.1, size: 1, density: 1 }, motes: { color: '#8ff7c6', kind: 'rise', rate: 6 } },
    finishDistance: 1900,
  }),
  // Celestial Ice Palace: pale gold and blue, everything at once
  '07': world({
    sky: { zenith: '#6683c8', mid: '#a6bce8', horizon: '#eef3fd', sun: '#fff0cf' },
    fog: { color: '#d5dff5' },
    light: { hemiSky: '#c6d6f4', hemiGround: '#8591ad', ambient: '#bccbee', sun: '#fff1d2', sunIntensity: 2.7 },
    snow: { color: '#fffaf0' },
    ground: { base: '#f4f8ff', speck: [185, 205, 240] },
    trail: { base: '#d9e5f6', speck: [165, 185, 225], shade: [140, 165, 215], divider: [105, 140, 210], rail: [90, 125, 205] },
    backdrop: { crop: 0.42 },
    // The finale: every signature hazard of Worlds 02-06 at once, each less often than in its own world
    aurora: 0.3,
    hazards: { wolf: true, shard: true, hole: true, gust: true, mist: true },
    gust: { startAt: 200, period: 260, jitter: 40 }, // gusts every ~260 m
    mist: { startAt: 900, period: 700, length: 110, ramp: 30, near: 10, far: 50, color: '#fff3dc' }, // two short banks (900-1010, 1600-1710 m); the last 290 m are clear
    patternWeights: {
      zigzag: 1.2, archWall: 1.2, wallRidge: 1.2,
      wolf: 0.7, wolfWall: 0.5, wolfPair: 0.4,
      shard: 0.7, shardWall: 0.5, shardPair: 0.4,
      hole: 0.7, holeWall: 0.5, holePair: 0.4,
    },
    mood: { tagline: 'Pale gold halls of the Ice Palace', tint: { color: '#ffe19a', amount: 0.4 }, snow: { fall: 0.75, drift: 0.8, size: 1.25, density: 1.2 }, motes: { color: '#ffe9a8', kind: 'twinkle', rate: 6 } },
    finishDistance: 2000,
  }),
}

export const defaultWorldId = '01'
export const worldIds = Object.keys(runnerThemes)
/** The runner theme for a world id; unknown ids fall back to World 01. */
export const themeFor = (id) => runnerThemes[id] ?? runnerThemes[defaultWorldId]
