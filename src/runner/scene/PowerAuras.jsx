// What Aisha looks like while a power-up runs (7.3): a golden ring at her feet (Magnet), a spinning ice bubble (Shield), and for Glacial Rush
// an icy glide trail on the ground plus speed lines. Cosmetic only; shown from the sim's state (sim.activePowerUps, sim.boost).
// Lives in a `noBend` group (it follows Aisha, who is not bent onto the spiral). Everything exists once and is only toggled visible.
import { useFrame } from '@react-three/fiber'
import { useEffect, useMemo, useRef } from 'react'
import { BufferAttribute, BufferGeometry, CanvasTexture, Color, DoubleSide, EdgesGeometry, IcosahedronGeometry, LineBasicMaterial, LineSegments, MeshBasicMaterial, PlaneGeometry, TorusGeometry } from 'three'
import { POWER, POWER_COLORS } from '../power.js'

const LINES = 26

function fadeStrip() { // white at the runner, clear at the far end: the glide trail's alpha
  const c = document.createElement('canvas'); c.width = 8; c.height = 64
  const g = c.getContext('2d'); const r = g.createLinearGradient(0, 0, 0, 64)
  r.addColorStop(0, 'rgba(255,255,255,0)'); r.addColorStop(1, 'rgba(255,255,255,1)')
  g.fillStyle = r; g.fillRect(0, 0, 8, 64)
  return new CanvasTexture(c)
}

export function PowerAuras({ sim, quality, reduceMotion, shieldColor = '#7fd6ff' }) {
  const ring = useRef(), wave = useRef(), bubble = useRef(), trail = useRef()
  const shieldBorn = useRef(-1)
  const parts = useMemo(() => {
    const additive = { transparent: true, depthWrite: false, toneMapped: false } // (normal blending: additive glows wash out to white on bright snow)
    const ringGeo = new TorusGeometry(0.85, 0.035, 8, 48)
    const ringMat = new MeshBasicMaterial({ color: POWER_COLORS.magnet, ...additive, opacity: 0.9 })
    const waveMat = new MeshBasicMaterial({ color: '#ffd36b', ...additive, opacity: 0.5 })
    const bubbleGeo = new IcosahedronGeometry(1.05, 1)
    const bubbleMat = new MeshBasicMaterial({ color: '#7fd6ff', ...additive, opacity: 0.2, side: DoubleSide })
    const edgesGeo = new EdgesGeometry(bubbleGeo)
    const edgesMat = new LineBasicMaterial({ color: '#9fdcff', transparent: true, opacity: 0.8, toneMapped: false })
    const tex = fadeStrip()
    const trailGeo = new PlaneGeometry(1.3, 6, 1, 1)
    const trailMat = new MeshBasicMaterial({ color: '#5fe8d8', map: tex, ...additive, opacity: 0, side: DoubleSide })
    const lineGeo = new BufferGeometry()
    lineGeo.setAttribute('position', new BufferAttribute(new Float32Array(LINES * 6), 3))
    const seeds = Array.from({ length: LINES }, () => ({ x: (Math.random() < 0.5 ? -1 : 1) * (1.6 + Math.random() * 4.5), y: 0.3 + Math.random() * 3.2, z: -Math.random() * 24, v: 34 + Math.random() * 14, len: 1.6 + Math.random() * 1.8 }))
    const lineMat = new LineBasicMaterial({ color: '#5fe8d8', ...additive, opacity: 0 })
    return { ringGeo, ringMat, waveMat, bubbleGeo, bubbleMat, edgesGeo, edgesMat, tex, trailGeo, trailMat, lineGeo, lineMat, seeds }
  }, [])
  useEffect(() => () => { for (const v of Object.values(parts)) if (v?.dispose) v.dispose() }, [parts])
  const lineObj = useMemo(() => { const l = new LineSegments(parts.lineGeo, parts.lineMat); l.frustumCulled = false; l.visible = false; return l }, [parts])
  const edgesObj = useMemo(() => new LineSegments(parts.edgesGeo, parts.edgesMat), [parts])
  const high = quality === 'high'
  useEffect(() => { parts.bubbleMat.color.set(shieldColor); parts.edgesMat.color.set(shieldColor).lerp(new Color('#ffffff'), 0.3) }, [parts, shieldColor]) // the Locker's shield style: colour only

  useFrame(({ clock }, rawDt) => {
    const s = sim.current
    const t = clock.elapsedTime
    const dt = Math.min(rawDt, 0.05)
    const a = s.activePowerUps
    const calm = reduceMotion.current // no blinking and no speed lines
    const over = s.phase !== 'running' && s.phase !== 'complete' && s.phase !== 'ready' // the run ended with a hit: nothing to show
    // Magnet: a gold ring around her feet that breathes; the last 1.5 s it fades (steadily, or blinking when motion is allowed)
    const m = a.magnetTimeRemaining > 0 && !over
    if (ring.current) {
      ring.current.visible = m
      if (m) {
        ring.current.position.set(s.x, s.y + 0.07, 0)
        const k = 0.92 + 0.08 * Math.sin(t * 5); ring.current.scale.set(k, k, k)
        const low = a.magnetTimeRemaining < 1.5
        parts.ringMat.opacity = low ? (calm ? 0.45 : 0.35 + 0.55 * (Math.sin(t * 16) > 0 ? 1 : 0)) : 0.9
      }
    }
    if (wave.current) {
      wave.current.visible = m && high
      if (wave.current.visible) { // a ripple that runs inward: the pull
        const ph = (t * 1.4) % 1; const k = 2.2 - 1.3 * ph
        wave.current.position.set(s.x, s.y + 0.06, 0); wave.current.scale.set(k, k, k); parts.waveMat.opacity = 0.55 * Math.sin(ph * Math.PI)
      }
    }
    // Shield: a translucent ice bubble that turns slowly; it swells in when picked up
    const sh = a.shieldActive && !over
    if (bubble.current) {
      bubble.current.visible = sh
      if (sh) {
        if (shieldBorn.current < 0) shieldBorn.current = t
        const born = Math.min(1, (t - shieldBorn.current) / 0.25)
        const k = (0.55 + 0.45 * born) * (1 + 0.02 * Math.sin(t * 3))
        bubble.current.position.set(s.x, s.y + 0.9, 0); bubble.current.rotation.set(t * 0.3, t * 0.9, 0); bubble.current.scale.set(k, k, k)
        parts.bubbleMat.opacity = 0.16 + 0.06 * Math.sin(t * 2.4)
        edgesObj.visible = high
      } else shieldBorn.current = -1
    }
    // Glacial Rush: an icy trail on the ground behind her, and speed lines streaking past
    const boost = Math.max(0, (s.boost - 1) / (POWER.rush.speed - 1)) // 0..1 as the speed builds up and dies down
    const r = boost > 0.02 && !over
    if (trail.current) {
      trail.current.visible = r
      if (r) { trail.current.position.set(s.x, 0.04, 3.4); parts.trailMat.opacity = 0.5 * boost * (0.85 + 0.15 * Math.sin(t * 20)) }
    }
    lineObj.visible = r && !calm && high // speed lines: high tier only (every extra draw call counts on a phone)
    if (lineObj.visible) {
      const p = parts.lineGeo.attributes.position.array
      parts.lineMat.opacity = 0.7 * boost
      for (let i = 0; i < LINES; i++) {
        const q = parts.seeds[i]
        q.z += q.v * dt
        if (q.z > 6) { q.z = -22 - Math.random() * 4; q.x = (Math.random() < 0.5 ? -1 : 1) * (1.6 + Math.random() * 4.5); q.y = 0.3 + Math.random() * 3.2 }
        p.set([q.x + s.x * 0.5, q.y, q.z, q.x + s.x * 0.5, q.y, q.z - q.len], i * 6)
      }
      parts.lineGeo.attributes.position.needsUpdate = true
    }
  })

  return (
    <group>
      <mesh ref={ring} geometry={parts.ringGeo} material={parts.ringMat} rotation={[Math.PI / 2, 0, 0]} visible={false} frustumCulled={false} />
      <mesh ref={wave} geometry={parts.ringGeo} material={parts.waveMat} rotation={[Math.PI / 2, 0, 0]} visible={false} frustumCulled={false} />
      <mesh ref={bubble} geometry={parts.bubbleGeo} material={parts.bubbleMat} visible={false} frustumCulled={false}><primitive object={edgesObj} /></mesh>
      <mesh ref={trail} geometry={parts.trailGeo} material={parts.trailMat} rotation={[-Math.PI / 2, 0, 0]} visible={false} frustumCulled={false} />
      <primitive object={lineObj} />
    </group>
  )
}
