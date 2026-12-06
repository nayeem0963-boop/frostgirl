// Spiral hazards (7.4), the picture: falling ice boulders, and crevasses (a gap across the trail) with the icy bridge Glacial Rush lays over them.
// The sim decides everything (sim.js: boulders, crevasses, wind); this only draws it. A boulder's growing shadow is drawn with the other footprints
// (scene/Obstacles.jsx) and the wind's snow flecks by the particle system (scene/Sparkles.jsx), so they cost no draw call of their own.
//
// Budget: boulders, chasms and bridges are one InstancedMesh each (3 draw calls, each hidden when nothing is on show). No model files; one texture drawn on a canvas.
import { useFrame } from '@react-three/fiber'
import { useEffect, useMemo } from 'react'
import { BoxGeometry, BufferAttribute, CanvasTexture, Color, IcosahedronGeometry, InstancedMesh, MeshBasicMaterial, MeshStandardMaterial, Object3D, PlaneGeometry, SRGBColorSpace } from 'three'
import { OBSTACLES, TRAIL_HALF_WIDTH } from '../config.js'
import { boulderHeight, boulderProgress } from '../sim/hazards.js'

const POOL = 8
const CHASM = { from: 46, to: 34, depth: 3.1 } // the gap opens between 46 and 34 m ahead (so it reads from far away); the drawn chasm is a little longer than its 1.8 m collider (crumbled rims)
const smooth = (t) => { const c = Math.min(1, Math.max(0, t)); return c * c * (3 - 2 * c) }
const flat = () => new PlaneGeometry(1, 1).rotateX(-Math.PI / 2)

function boulderGeometry() {
  const g = new IcosahedronGeometry(1, 1).toNonIndexed()
  g.deleteAttribute('uv')
  const pos = g.attributes.position
  const col = new Float32Array(pos.count * 3)
  const lo = new Color('#2a6fb8'), hi = new Color('#e4f6ff'), c = new Color()
  for (let i = 0; i < pos.count; i += 3) { // one colour per triangle: faceted ice, lighter on top, a little irregular
    const y = (pos.getY(i) + pos.getY(i + 1) + pos.getY(i + 2)) / 3
    const jitter = ((Math.imul(i + 7, 2654435761) >>> 0) % 1000) / 1000
    c.copy(lo).lerp(hi, Math.min(1, Math.max(0, 0.5 + y * 0.45 + (jitter - 0.5) * 0.35)))
    for (let k = 0; k < 3; k++) { col[(i + k) * 3] = c.r; col[(i + k) * 3 + 1] = c.g; col[(i + k) * 3 + 2] = c.b }
  }
  g.setAttribute('color', new BufferAttribute(col, 3))
  const r = OBSTACLES.boulder.halfW * 1.15, h = OBSTACLES.boulder.y1 / 2 // drawn a touch wider than its box: it reads as a boulder, and the box is the smaller one
  g.scale(r, h, r)
  return g
}

/** The chasm: dark water-blue depth, an icy lip, a jagged edge. Stretched across the trail. */
function chasmTexture() {
  const c = document.createElement('canvas'); c.width = 256; c.height = 64
  const g = c.getContext('2d')
  let a = 11
  const rnd = () => ((a = (a * 16807) % 2147483647) / 2147483647)
  const edge = (inset, fill) => {
    g.beginPath(); g.moveTo(0, 32)
    for (let x = 0; x <= 256; x += 8) g.lineTo(x, inset + rnd() * 5)
    for (let x = 256; x >= 0; x -= 8) g.lineTo(x, 64 - inset - rnd() * 5)
    g.closePath(); g.fillStyle = fill; g.fill()
  }
  edge(6, '#eaf6ff') // the icy lip
  const d = g.createLinearGradient(0, 0, 0, 64); d.addColorStop(0, '#1b5fa6'); d.addColorStop(0.5, '#04132e'); d.addColorStop(1, '#1b5fa6')
  edge(12, d)
  const t = new CanvasTexture(c); t.colorSpace = SRGBColorSpace
  return t
}

export function Hazards({ sim }) {
  const parts = useMemo(() => {
    const group = new Object3D()
    const stone = new MeshStandardMaterial({ vertexColors: true, roughness: 0.25, metalness: 0.05, flatShading: true, emissive: new Color('#2f78b8'), emissiveIntensity: 0.5 })
    const decal = (map, extra = {}) => new MeshBasicMaterial({ map, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, ...extra }) // (front side only: a transparent double-sided mesh is drawn twice)
    const bridgeMat = new MeshStandardMaterial({ color: '#bff6ff', emissive: new Color('#52e0ff'), emissiveIntensity: 0.7, roughness: 0.15, transparent: true, opacity: 0.82 })
    const make = (name, geo, mat) => { const m = new InstancedMesh(geo, mat, POOL); m.name = name; m.frustumCulled = false; m.count = 0; m.visible = false; group.add(m); return m }
    const boulders = make('hazard-boulders', boulderGeometry(), stone)
    const chasms = make('hazard-chasms', flat(), decal(chasmTexture(), { polygonOffsetFactor: -4 })); chasms.renderOrder = 2
    const bridges = make('hazard-bridges', new BoxGeometry(TRAIL_HALF_WIDTH * 2, 0.14, 2.8), bridgeMat); bridges.renderOrder = 3
    return { group, boulders, chasms, bridges }
  }, [])
  useEffect(() => () => { for (const m of [parts.boulders, parts.chasms, parts.bridges]) { m.geometry.dispose(); m.material.map?.dispose(); m.material.dispose() } }, [parts])
  const tmp = useMemo(() => new Object3D(), [])

  useFrame(({ clock }) => {
    const s = sim.current
    const t = clock.elapsedTime
    let nb = 0, nc = 0, nr = 0
    for (const o of s.obstacles) {
      if (!o.active || !o.variant) continue
      const ahead = o.dist - s.dist
      if (o.variant === 'boulder') {
        if (o.tele < 0 && !o.landed) continue // still far up in the sky: nothing to see yet
        const p = o.landed ? 1 : boulderProgress(o.tele)
        // (its growing shadow is drawn with the other footprints, in scene/Obstacles.jsx)
        const y = OBSTACLES.boulder.y1 / 2 + (o.landed ? 0 : boulderHeight(p))
        tmp.position.set(o.x, y, -ahead)
        tmp.rotation.set(o.landed ? 0.1 : p * 2.2, o.id * 1.7 + (o.landed ? 0 : p * 3), o.landed ? 0.05 : p * 1.3)
        tmp.scale.setScalar(1); tmp.updateMatrix(); parts.boulders.setMatrixAt(nb++, tmp.matrix)
      } else if (o.variant === 'crevasse') {
        if (ahead > CHASM.from + 6 || ahead < -6) continue
        const open = smooth((CHASM.from - ahead) / (CHASM.from - CHASM.to)) // a crack, then the gap opens
        tmp.position.set(0, 0.06, -ahead); tmp.rotation.set(0, 0, 0)
        tmp.scale.set(TRAIL_HALF_WIDTH * 2 + 0.4, 1, Math.max(0.12, CHASM.depth * (0.08 + 0.92 * open))); tmp.updateMatrix(); parts.chasms.setMatrixAt(nc++, tmp.matrix)
        if (o.bridged && o.bridgeT > 0 && ahead > -5) { // the ice bridge grows across the gap from the near side
          const e = 1 - (1 - o.bridgeT) ** 3
          tmp.position.set(0, 0.1 + 0.03 * Math.sin(t * 3 + o.id), -ahead); tmp.scale.set(1, 1, Math.max(0.01, e)); tmp.updateMatrix(); parts.bridges.setMatrixAt(nr++, tmp.matrix)
        }
      }
    }
    for (const [m, n] of [[parts.boulders, nb], [parts.chasms, nc], [parts.bridges, nr]]) { m.count = n; m.visible = n > 0; m.instanceMatrix.needsUpdate = true }
  })
  return <primitive object={parts.group} />
}
