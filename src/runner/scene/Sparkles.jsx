// Sparkles (7.3): one pooled Points object (a single draw call) for every little particle effect of the orbs and power-ups:
//  - a frost glitter that drifts up from standard orbs, and a bigger coloured one from power-up orbs;
//  - a burst when an orb or power-up is collected, ice shards when the shield breaks, chips when Glacial Rush smashes an obstacle;
//  - a frost trail behind Aisha during Glacial Rush, and gold motes drawn in toward her during Magnet.
//  - 7.4: flecks of snow blown sideways across the trail while a wind gust is coming and blowing (not with Reduce motion; fewer on the low tier).
// The sim queues the bursts (sim.fx); everything else is read from the sim's state. Particles are cosmetic: nothing here feeds back into the sim.
import { useFrame } from '@react-three/fiber'
import { useEffect, useMemo } from 'react'
import { BufferAttribute, BufferGeometry, CanvasTexture, Color, Points, PointsMaterial } from 'three'
import { POWER_ACCENT, POWER_COLORS } from '../power.js'
import { HAZARD } from '../config.js'
import { windPhase } from '../sim/hazards.js'

const N = 260
const GLITTER = new Color('#4deeea') // the Standard Ice orb's cyan
const ICE = [new Color('#7fd0ff'), new Color('#bfeaff'), new Color('#4fb8f0')] // shades that still show against bright snow
const col = (hex) => new Color(hex)
const WIND_FLECK = new Color('#eaf6ff')
const BURST = { magnet: '#ffb703', shield: '#48cae4', rush: '#00f5d4', aurora: '#f72585' } // a brighter second colour per type: the shield's own sapphire is too dark to glow
const rand = (a, b) => a + Math.random() * (b - a)

function softDot() {
  const c = document.createElement('canvas'); c.width = c.height = 32
  const g = c.getContext('2d'); const r = g.createRadialGradient(16, 16, 0, 16, 16, 16)
  r.addColorStop(0, 'rgba(255,255,255,1)'); r.addColorStop(0.35, 'rgba(255,255,255,0.7)'); r.addColorStop(1, 'rgba(255,255,255,0)')
  g.fillStyle = r; g.fillRect(0, 0, 32, 32)
  return new CanvasTexture(c)
}

export function Sparkles({ sim, quality, reduceMotion, trailColor = null, motes = null }) {
  const { points, geo, mat, st } = useMemo(() => {
    const geo = new BufferGeometry()
    geo.setAttribute('position', new BufferAttribute(new Float32Array(N * 3).fill(0).map((_, i) => (i % 3 === 1 ? -100 : 0)), 3))
    geo.setAttribute('color', new BufferAttribute(new Float32Array(N * 4), 4)) // RGBA: particles fade by alpha, so they stay visible on bright snow
    const mat = new PointsMaterial({ size: 0.17, map: softDot(), vertexColors: true, transparent: true, depthWrite: false, sizeAttenuation: true, toneMapped: false })
    const st = { vel: new Float32Array(N * 3), life: new Float32Array(N), max: new Float32Array(N).fill(1), base: new Float32Array(N * 3), grav: new Float32Array(N), head: 0, acc: 0, ring: 0 }
    const points = new Points(geo, mat); points.frustumCulled = false
    return { points, geo, mat, st }
  }, [])
  useEffect(() => () => { geo.dispose(); mat.map?.dispose(); mat.dispose() }, [geo, mat])

  /** Add one particle (ring buffer: the oldest is reused when the pool is full). */
  const trailTint = useMemo(() => new Color(), [])
  const moteTint = useMemo(() => new Color(), [])
  useEffect(() => { if (motes) moteTint.set(motes.color) }, [motes, moteTint])
  useEffect(() => { if (trailColor) trailTint.set(trailColor) }, [trailColor, trailTint])
  const emit = (x, y, z, vx, vy, vz, life, color, grav = 0) => {
    const i = st.head; st.head = (st.head + 1) % N
    const p = geo.attributes.position.array
    p[i * 3] = x; p[i * 3 + 1] = y; p[i * 3 + 2] = z
    st.vel[i * 3] = vx; st.vel[i * 3 + 1] = vy; st.vel[i * 3 + 2] = vz
    st.life[i] = life; st.max[i] = life; st.grav[i] = grav
    st.base[i * 3] = color.r; st.base[i * 3 + 1] = color.g; st.base[i * 3 + 2] = color.b
  }
  const burst = (x, y, z, n, speed, life, color, { grav = 0, up = 0.5, spread = 1 } = {}) => {
    for (let k = 0; k < n; k++) {
      const a = Math.random() * Math.PI * 2, e = rand(-0.4, 1) * spread, sp = speed * rand(0.5, 1)
      const c = Array.isArray(color) ? color[k % color.length] : color
      emit(x + Math.cos(a) * 0.1, y, z + Math.sin(a) * 0.1, Math.cos(a) * sp * (1 - Math.abs(e) * 0.4), e * sp * 0.8 + up, Math.sin(a) * sp * (1 - Math.abs(e) * 0.4), life * rand(0.7, 1), c, grav)
    }
  }

  useFrame((_, rawDt) => {
    const s = sim.current
    const dt = Math.min(rawDt, 0.05)
    // ---- requests queued by the sim this frame (always emptied, even while paused or when nothing is drawn)
    for (const f of s.fx) {
      const z = -f.ahead
      if (f.kind === 'orb') burst(f.x, f.y, z, 7, 2.4, 0.5, [col(POWER_COLORS.standard), GLITTER])
      else if (f.kind === 'power') {
        const c = col(POWER_ACCENT[f.type]); burst(f.x, f.y, z, 20, 4, 0.85, [c, col(BURST[f.type]), GLITTER], { up: 1 })
        for (let k = 0; k < 10; k++) { const a = (k / 10) * Math.PI * 2; emit(f.x, f.y, z, Math.cos(a) * 5, 0.3, Math.sin(a) * 5, 0.6, c) } // a flat ring
      } else if (f.kind === 'shield') burst(f.x, f.y, 0, 34, 6, 0.9, ICE, { grav: 12, up: 1.5 }) // the bubble breaks into ice
      else if (f.kind === 'boulder') burst(f.x, 0.2, z, 26, 5, 0.8, [...ICE, GLITTER], { grav: 12, up: 1.6 }) // an ice boulder crashes down: a spray of ice and snow
      else if (f.kind === 'bridge') burst(f.x, 0.3, z, 14, 4, 0.7, [col(POWER_ACCENT.rush), ...ICE], { grav: 4, up: 0.8 }) // the icy bridge forms
      else if (f.kind === 'smash') burst(f.x, f.y, z, 24, 6, 0.7, [...ICE, col(POWER_ACCENT.rush)], { grav: 10, up: 1.2 })
    }
    s.fx.length = 0
    if (s.paused) return

    const scroll = s.phase === 'running' ? s.speed * s.boost : s.phase === 'complete' ? s.speed : 0 // everything stays put in the world, so it moves toward and past Aisha
    const a = s.activePowerUps
    const rate = quality === 'min' ? 0 : quality === 'low' ? 0.5 : 1
    if (s.phase === 'running' || s.phase === 'ready') {
      // ambient frost glitter around orbs in front of her, and a coloured glow around power-up orbs
      for (const o of s.orbs) {
        const ahead = o.dist - s.dist
        if (!o.active || o.taken || ahead > 38 || ahead < -1) continue
        if (Math.random() < dt * 1.3 * rate) emit(o.x + rand(-0.3, 0.3), o.y + rand(-0.2, 0.3), -ahead + rand(-0.3, 0.3), rand(-0.1, 0.1), rand(0.25, 0.6), 0, rand(0.6, 1), GLITTER)
      }
      for (const p of s.powerOrbs) {
        const ahead = p.dist - s.dist
        if (!p.active || p.taken || ahead > 60 || ahead < -1) continue
        if (Math.random() < dt * 14 * Math.max(rate, 0.5)) { const ang = Math.random() * Math.PI * 2; emit(p.x + Math.cos(ang) * 0.6, p.y + rand(-0.4, 0.5), -ahead + Math.sin(ang) * 0.6, 0, rand(0.3, 0.9), 0, rand(0.6, 1.1), col(POWER_ACCENT[p.type])) }
      }
    }
    if (s.phase === 'running') {
      const ph = windPhase(s.wind) // wind (7.4): snow flecks streaming across the trail from the side the gust comes from
      if (ph && rate && !reduceMotion?.current) {
        const k = ph === 'warn' ? 0.3 * (s.wind.t / HAZARD.wind.warn) : 0.4 + 0.6 * Math.min(1, Math.abs(s.windForce) / HAZARD.wind.force)
        for (let n = 0, want = 60 * k * rate * dt; n < 3 && Math.random() < want / (n + 1); n++) emit(s.x - s.wind.dir * 8 + rand(-1.5, 1.5), rand(0.3, 2.8), rand(-12, 1), s.wind.dir * rand(13, 19), rand(-0.2, 0.3), 0, 0.55, WIND_FLECK)
      }
      if (motes && rate && !reduceMotion?.current && Math.random() < dt * motes.rate * rate) { // the world's own glints in the air (runnerThemes `mood.motes`): off with Reduce motion, half as many on the low tier
        const y = motes.kind === 'rise' ? rand(0.1, 1.5) : rand(0.4, 4)
        emit(s.x + rand(-9, 9), y, rand(-26, 1), motes.kind === 'drift' ? rand(0.4, 1) : rand(-0.15, 0.15), motes.kind === 'rise' ? rand(0.5, 1.1) : motes.kind === 'drift' ? rand(-0.2, 0.1) : 0, 0, motes.kind === 'twinkle' ? rand(0.5, 1) : rand(2, 3.2), moteTint)
      }
      if (trailColor && rate && !reduceMotion?.current && s.grounded && Math.random() < dt * 22 * rate) emit(s.x + rand(-0.12, 0.12), 0.06 + rand(0, 0.08), rand(0.1, 0.4), rand(-0.25, 0.25), rand(0.15, 0.5), rand(0.5, 1.5), rand(0.45, 0.8), trailTint) // the Locker's boot trail: little motes off her heels
      if (a.rushTimeRemaining > 0) for (let k = 0; k < (rate ? 3 : 2); k++) emit(s.x + rand(-0.3, 0.3), s.y + rand(0.05, 0.6), rand(0.1, 0.5), rand(-0.3, 0.3), rand(0, 0.5), rand(1, 3), rand(0.35, 0.6), Math.random() < 0.5 ? col(POWER_COLORS.rush) : col(POWER_ACCENT.rush)) // the frost trail
      if (a.magnetTimeRemaining > 0 && Math.random() < dt * 14 * Math.max(rate, 0.5)) { const ang = Math.random() * Math.PI * 2; emit(s.x + Math.cos(ang) * 1.5, s.y + 0.15, Math.sin(ang) * 1.5, -Math.cos(ang) * 2.6, 0.5, -Math.sin(ang) * 2.6, 0.5, col(POWER_ACCENT.magnet)) } // gold motes drawn in
    }

    // ---- move and fade (by alpha)
    const p = geo.attributes.position.array, c = geo.attributes.color.array
    for (let i = 0; i < N; i++) {
      if (st.life[i] <= 0) continue
      st.life[i] -= dt
      if (st.life[i] <= 0) { p[i * 3 + 1] = -100; c[i * 4 + 3] = 0; continue }
      st.vel[i * 3 + 1] -= st.grav[i] * dt
      p[i * 3] += st.vel[i * 3] * dt; p[i * 3 + 1] = Math.max(0.02, p[i * 3 + 1] + st.vel[i * 3 + 1] * dt); p[i * 3 + 2] += (st.vel[i * 3 + 2] + scroll) * dt
      const f = (st.life[i] / st.max[i]) ** 0.7
      c[i * 4] = st.base[i * 3]; c[i * 4 + 1] = st.base[i * 3 + 1]; c[i * 4 + 2] = st.base[i * 3 + 2]; c[i * 4 + 3] = f
    }
    geo.attributes.position.needsUpdate = true; geo.attributes.color.needsUpdate = true
  })
  return <primitive object={points} />
}
