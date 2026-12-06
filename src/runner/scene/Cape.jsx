// A short cape in the colour chosen in the Locker (cosmetics.js, "Cape colours"): a tapering panel that hangs from Aisha's shoulders down her back
// and lifts and ripples with her speed. One small mesh whose vertices are rewritten in place every frame (no allocations). It has no physics and
// no collision, so it never changes her hitbox. With Reduce motion it hangs still. Hidden when no cape is chosen. Lives in a `noBend` group like Aisha.
import { useFrame } from '@react-three/fiber'
import { useEffect, useMemo } from 'react'
import { BufferAttribute, BufferGeometry, Color, DoubleSide, Mesh, MeshLambertMaterial } from 'three'

const ROWS = 8
const TOP_W = 0.13 // half width at the shoulders
const DROP = 0.5

export function Cape({ sim, color, reduceMotion }) {
  const { mesh, geo, mat } = useMemo(() => {
    const geo = new BufferGeometry()
    geo.setAttribute('position', new BufferAttribute(new Float32Array((ROWS + 1) * 2 * 3), 3))
    const n = new Float32Array((ROWS + 1) * 2 * 3); for (let i = 0; i < n.length; i += 3) n[i + 2] = 1 // faces the camera; lit like the rest of her
    geo.setAttribute('normal', new BufferAttribute(n, 3))
    const idx = []
    for (let i = 0; i < ROWS; i++) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2) }
    geo.setIndex(idx)
    const mat = new MeshLambertMaterial({ color: '#e63946', side: DoubleSide })
    const mesh = new Mesh(geo, mat); mesh.frustumCulled = false; mesh.visible = false
    return { mesh, geo, mat }
  }, [])
  useEffect(() => () => { geo.dispose(); mat.dispose() }, [geo, mat])
  const tint = useMemo(() => new Color(), [])
  useEffect(() => { if (color) mat.color.copy(tint.set(color)); mat.emissive.copy(tint).multiplyScalar(0.4); mesh.visible = !!color }, [color, mat, mesh, tint])

  useFrame(({ clock }) => {
    const s = sim.current
    if (!color || !s) return
    const t = clock.elapsedTime
    const calm = reduceMotion.current
    const running = s.phase === 'running' || s.phase === 'complete'
    const flow = running ? Math.min(1, (s.speed * s.boost) / 12) : 0.1 // the faster she runs, the more it lifts and streams back
    const top = s.y + (s.anim === 'duck' ? 0.9 : 1.36)
    const p = geo.attributes.position.array
    for (let i = 0; i <= ROWS; i++) {
      const u = i / ROWS
      const w = TOP_W * (1 + u * 0.35)
      const ripple = calm ? 0 : Math.sin(t * 10 - u * 5) * 0.035 * u * (0.5 + flow)
      const cx = s.x + (calm ? 0 : Math.sin(t * 4 + u * 2) * 0.02 * u)
      const cy = top - u * DROP * (1 - 0.12 * flow)
      const cz = (s.knock ?? 0) + 0.16 + u * (0.08 + 0.3 * flow) + ripple
      p[i * 6] = cx - w; p[i * 6 + 1] = cy; p[i * 6 + 2] = cz
      p[i * 6 + 3] = cx + w; p[i * 6 + 4] = cy; p[i * 6 + 5] = cz
    }
    geo.attributes.position.needsUpdate = true
  })
  return <primitive object={mesh} />
}
