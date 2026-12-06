// Weather and lighting (7.5), the picture. The simulation holds the state (sim/weather.js: how far the run is from Alpine day to twilight, whether a
// squall is blowing, how bright the aurora is); everything here eases toward it with the frame's delta time, so a restart or a squall never snaps.
//
//   WeatherRig   sky colours, fog (colour + distance), the three lights and the painted horizon, blended from the world's own look toward a dusk and a
//                twilight palette. Colours are preallocated and written in place: nothing is allocated per frame.
//   WeatherSnow  one pooled Points object for the snowfall: fall speed, sideways drift (and a wind gust's lean), flake size and how many flakes are drawn
//                follow the weather. It replaces the plain snowfall of the expedition in the runner only.
//
// Reduce motion: the light changes more slowly and stops at 60 % of the way to twilight, a squall is only a little heavier than light snow, flakes fall and
// drift at under half the speed and fewer are drawn, and the aurora (scene/Aurora.jsx) holds still and dimmer.
import { useFrame } from '@react-three/fiber'
import { useEffect, useMemo } from 'react'
import { BufferAttribute, BufferGeometry, Color, Points, PointsMaterial } from 'three'
import { getSnowflakeTexture } from '../../expedition/scene/textures.js'
import { BLEND, PALETTES, paletteWeights, snowParams, squallFog } from '../sim/weather.js'

/** What the rig fills in and the other scene parts read: the sky shader's uniforms, the horizon painting's material, and the fog as it is right now. */
export function createAtmosphere() {
  return { sky: null, backdrop: null, fog: { color: new Color(), near: 70, far: 520 } }
}

const NIGHT_EASE = 2 // per second
const REDUCE = { ease: 0.7, cap: 0.6 }
const BACKDROP_NIGHT = new Color('#8a97d6')
const W = {}
const XFADE = 3 // per second: how fast the picture settles on a new world's palette (about a second), so choosing another world never snaps
const K = { v: 1 } // this frame's blend factor: 1 on the first frame (set directly), then 1 - e^(-XFADE dt)
const sm = (cur, target) => cur + (target - cur) * K.v

/** Palettes for a theme: its own colours (day), and each of them blended `BLEND` of the way toward the dusk / twilight palette. */
function buildPalettes(t) {
  const c = (hex) => new Color(hex)
  const mix = (day, to) => c(day).lerp(c(to), BLEND)
  const pal = (from, to) => ({
    zenith: mix(from.sky.zenith, to.sky.zenith), mid: mix(from.sky.mid, to.sky.mid), horizon: mix(from.sky.horizon, to.sky.horizon), sun: mix(from.sky.sun, to.sky.sun),
    fog: mix(from.fog.color, to.fog), hemiSky: mix(from.light.hemiSky, to.light.hemiSky), hemiGround: mix(from.light.hemiGround, to.light.hemiGround),
    ambient: mix(from.light.ambient, to.light.ambient), lightSun: mix(from.light.sun, to.light.sun),
    hemiI: from.light.hemiIntensity + (to.light.hemiIntensity - from.light.hemiIntensity) * BLEND,
    ambI: from.light.ambientIntensity + (to.light.ambientIntensity - from.light.ambientIntensity) * BLEND,
    sunI: from.light.sunIntensity + (to.light.sunIntensity - from.light.sunIntensity) * BLEND * 0.6, // the sun's intensity drops less: it is the one light with a direction
    nearK: to.fogScale.near, farK: to.fogScale.far,
  })
  const day = {
    zenith: c(t.sky.zenith), mid: c(t.sky.mid), horizon: c(t.sky.horizon), sun: c(t.sky.sun), fog: c(t.fog.color), hemiSky: c(t.light.hemiSky), hemiGround: c(t.light.hemiGround),
    ambient: c(t.light.ambient), lightSun: c(t.light.sun), hemiI: t.light.hemiIntensity, ambI: t.light.ambientIntensity, sunI: t.light.sunIntensity, nearK: 1, farK: 1,
  }
  return { day, dusk: pal(t, PALETTES.dusk), twilight: pal(t, PALETTES.twilight) }
}

function blend(out, P, w, key) {
  const d = P.day[key], u = P.dusk[key], t = P.twilight[key]
  out.r = sm(out.r, d.r * w.day + u.r * w.dusk + t.r * w.twilight)
  out.g = sm(out.g, d.g * w.day + u.g * w.dusk + t.g * w.twilight)
  out.b = sm(out.b, d.b * w.day + u.b * w.dusk + t.b * w.twilight)
  return out
}
const num = (P, w, key) => P.day[key] * w.day + P.dusk[key] * w.dusk + P.twilight[key] * w.twilight

export function WeatherRig({ sim, theme, rig, lights, reduceMotion }) {
  const P = useMemo(() => buildPalettes(theme), [theme])
  const st = useMemo(() => ({ night: 0, first: true, tmp: new Color() }), [])
  useFrame(({ scene }, raw) => {
    const s = sim.current
    const dt = Math.min(raw, 0.05)
    const reduce = reduceMotion.current
    const target = reduce ? Math.min(s.lightingT, REDUCE.cap) : s.lightingT
    st.night = st.first ? target : st.night + (target - st.night) * (1 - Math.exp(-dt * (reduce ? REDUCE.ease : NIGHT_EASE)))
    // (st.first is cleared after the blend factor is chosen, below)
    paletteWeights(st.night, W)
    K.v = st.first ? 1 : 1 - Math.exp(-dt * XFADE)
    const f = rig.fog
    blend(f.color, P, W, 'fog')
    const fog = squallFog(theme.fog.near * num(P, W, 'nearK'), theme.fog.far * num(P, W, 'farK'), s.squall * (reduce ? 0.4 : 1))
    f.near = sm(f.near, fog.near); f.far = sm(f.far, fog.far)
    if (scene.fog) { scene.fog.color.copy(f.color); scene.fog.near = f.near; scene.fog.far = f.far } // (the mist of World 05 then takes it from here: MistFog)
    if (scene.background?.isColor) scene.background.copy(f.color)
    const u = rig.sky
    if (u) { blend(u.uZenith.value, P, W, 'zenith'); blend(u.uMid.value, P, W, 'mid'); blend(u.uHorizon.value, P, W, 'horizon'); blend(u.uSunColor.value, P, W, 'sun') }
    const { hemi, amb, sun } = lights
    if (hemi.current) { blend(hemi.current.color, P, W, 'hemiSky'); blend(hemi.current.groundColor, P, W, 'hemiGround'); hemi.current.intensity = sm(hemi.current.intensity, num(P, W, 'hemiI')) }
    if (amb.current) { blend(amb.current.color, P, W, 'ambient'); amb.current.intensity = sm(amb.current.intensity, num(P, W, 'ambI')) }
    if (sun.current) { blend(sun.current.color, P, W, 'lightSun'); sun.current.intensity = sm(sun.current.intensity, num(P, W, 'sunI')) }
    const b = rig.backdrop
    if (b) b.color.setRGB(1, 1, 1).lerp(BACKDROP_NIGHT, st.night * 0.7) // the painted horizon darkens and cools with the evening
    st.first = false
  })
  return null
}

const FLAKE_BOX = 60
export function WeatherSnow({ sim, count = 1100, color = '#ffffff', reduceMotion, mood }) {
  const { geometry, seeds, material, base } = useMemo(() => {
    const pos = new Float32Array(count * 3)
    const seeds = new Float32Array(count)
    for (let i = 0; i < count; i++) {
      pos[i * 3] = (Math.random() - 0.5) * FLAKE_BOX
      pos[i * 3 + 1] = Math.random() * 30
      pos[i * 3 + 2] = (Math.random() - 0.5) * FLAKE_BOX
      seeds[i] = Math.random()
    }
    const geometry = new BufferGeometry()
    geometry.setAttribute('position', new BufferAttribute(pos, 3))
    const material = new PointsMaterial({ size: 0.09, map: getSnowflakeTexture(), transparent: true, opacity: 0.9, depthWrite: false, color, sizeAttenuation: true })
    return { geometry, seeds, material, base: new Color(color) }
  }, [count, color])
  const points = useMemo(() => { const p = new Points(geometry, material); p.frustumCulled = false; p.name = 'weather-snow'; return p }, [geometry, material])
  const par = useMemo(() => ({}), [])
  const tint = useMemo(() => new Color('#b9c6f2'), [])
  useEffect(() => () => { geometry.dispose(); material.dispose() }, [geometry, material])
  useFrame(({ camera, clock }, raw) => {
    const s = sim.current
    if (s.paused) return
    const dt = Math.max(0, Math.min(raw, 0.05))
    snowParams(s, reduceMotion.current, par)
    if (mood) { par.fall *= mood.fall; par.drift *= mood.drift; par.size *= mood.size; par.density = Math.min(1, par.density * mood.density) } // the world's own weather (runnerThemes `mood.snow`)
    const n = Math.max(1, Math.round(count * par.density))
    geometry.setDrawRange(0, n) // fewer flakes in light snow: the rest stay pooled, nothing is allocated or freed
    material.size = 0.09 * par.size
    material.color.copy(base).lerp(tint, s.lightingT * 0.5) // a cooler snow in the evening light
    const p = geometry.attributes.position.array
    const t = clock.elapsedTime
    const cx = camera.position.x, cy = camera.position.y, cz = camera.position.z
    for (let i = 0; i < n; i++) {
      const k = seeds[i]
      let x = p[i * 3] + ((1.4 + Math.sin(t * 0.3 + k * 6) * 0.8) * par.drift) * dt
      let y = p[i * 3 + 1] - (0.7 + k * 0.6) * par.fall * dt
      let z = p[i * 3 + 2] + Math.cos(t * 0.5 + k * 9) * 0.4 * par.drift * dt
      const rx = x - cx, rz = z - cz
      if (rx > 30) x -= FLAKE_BOX; else if (rx < -30) x += FLAKE_BOX
      if (rz > 30) z -= FLAKE_BOX; else if (rz < -30) z += FLAKE_BOX
      if (y < cy - 12) y += 30; else if (y > cy + 18) y -= 30
      p[i * 3] = x; p[i * 3 + 1] = y; p[i * 3 + 2] = z
    }
    geometry.attributes.position.needsUpdate = true
  })
  return <primitive object={points} />
}
