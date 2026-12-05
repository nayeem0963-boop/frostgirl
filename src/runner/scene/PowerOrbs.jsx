// Power-up orbs (7.3): Magnet, Shield, Glacial Rush, Aurora Multiplier. Each type is a faceted or banded "core" plus an additive "aura" (rings, a lattice,
// spires, a halo), drawn as two InstancedMeshes per type from shared geometry and materials: at most 8 draw calls, and only the types in view draw at all
// (a mesh with no instance is hidden). No textures and no model files. Collection is decided by the sim (sim.js collectPower); this is only the picture.
import { useFrame } from '@react-three/fiber'
import { useEffect, useMemo } from 'react'
import { AdditiveBlending, Color, ConeGeometry, Euler, IcosahedronGeometry, InstancedMesh, BufferAttribute, Matrix4, MeshBasicMaterial, Object3D, OctahedronGeometry, SphereGeometry, TorusGeometry, Vector3 } from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { POWER, POWER_ACCENT, POWER_COLORS, POWER_TYPES } from '../power.js'

const DRAW_AHEAD = 70 // power-up orbs are rare and worth seeing early
const LIGHT = new Vector3(0.4, 0.8, 0.5).normalize()

/** Bake colour into a geometry: a vertical gradient `from` (bottom) -> `to` (top) shaded by a fixed light, so a flat unlit material still reads as a solid, faceted gem. */
function bake(geometry, from, to = from, flat = false) {
  const g = flat && geometry.index ? geometry.toNonIndexed() : geometry
  g.computeVertexNormals()
  const pos = g.attributes.position, nor = g.attributes.normal
  const a = new Color(from), b = new Color(to), c = new Color()
  let lo = Infinity, hi = -Infinity
  for (let i = 0; i < pos.count; i++) { lo = Math.min(lo, pos.getY(i)); hi = Math.max(hi, pos.getY(i)) }
  const col = new Float32Array(pos.count * 3)
  const n = new Vector3()
  for (let i = 0; i < pos.count; i++) {
    n.fromBufferAttribute(nor, i)
    const shade = 0.58 + 0.5 * Math.max(0, n.dot(LIGHT))
    c.copy(a).lerp(b, (pos.getY(i) - lo) / Math.max(1e-6, hi - lo)).multiplyScalar(shade)
    col.set([c.r, c.g, c.b], i * 3)
  }
  g.setAttribute('color', new BufferAttribute(col, 3))
  return g
}
const turned = (g, x = 0, y = 0, z = 0) => g.applyMatrix4(new Matrix4().makeRotationFromEuler(new Euler(x, y, z)))
const merge = (list) => { const g = mergeGeometries(list.map((x) => { for (const k of Object.keys(x.attributes)) if (!['position', 'normal', 'color'].includes(k)) x.deleteAttribute(k); return x.index ? x.toNonIndexed() : x })); list.forEach((x) => x.dispose()); return g }

/** Core and aura geometry per type. Radii are around 0.35-0.7 m: the pickup radius is 0.55 m. */
function build(type) {
  if (type === 'magnet') {
    const arc = () => new TorusGeometry(0.62, 0.035, 6, 24, Math.PI) // a magnetic arc
    return {
      core: bake(new SphereGeometry(0.34, 14, 10), '#c77700', '#ffd36b'),
      aura: merge([turned(arc(), Math.PI / 2.4, 0, 0), turned(arc(), -Math.PI / 2.4, Math.PI / 2, Math.PI)]),
    }
  }
  if (type === 'shield') {
    const ring = () => new TorusGeometry(0.58, 0.04, 3, 6) // sharp, angular: reads as ice
    return {
      core: bake(new IcosahedronGeometry(0.36, 0), '#023e7d', '#48cae4', true), // a cut gem
      aura: merge([ring(), turned(ring(), Math.PI / 2, 0, 0), turned(ring(), 0, Math.PI / 2, 0)]), // a lattice of three crossing rings
    }
  }
  if (type === 'rush') {
    const core = new OctahedronGeometry(0.4, 0); core.scale(0.8, 1.25, 0.8)
    const spire = (x, y, z) => { // a thin cone pointing away from the core
      const g = new ConeGeometry(0.07, 0.5, 4); g.translate(0, 0.72, 0)
      const d = new Vector3(x, y, z).normalize(); const q = new Object3D(); q.quaternion.setFromUnitVectors(new Vector3(0, 1, 0), d); q.updateMatrix()
      return g.applyMatrix4(q.matrix)
    }
    return {
      core: bake(core, '#009b86', '#b8fff3', true),
      aura: merge([spire(1, 0, 0), spire(-1, 0, 0), spire(0, 0, 1), spire(0, 0, -1), spire(0.7, 0.7, 0), spire(-0.7, -0.7, 0), spire(0, 0.7, 0.7), spire(0, -0.7, -0.7)]),
    }
  }
  // aurora: a violet-to-pink sphere, a ring and a soft halo
  return {
    core: bake(new SphereGeometry(0.36, 14, 10), POWER_COLORS.aurora, '#f72585'),
    aura: merge([turned(new TorusGeometry(0.72, 0.045, 6, 32), Math.PI / 2.8, 0, 0.3), new SphereGeometry(0.58, 12, 8)]),
  }
}

const SPIN = { magnet: 1.4, shield: 1.0, rush: 5.5, aurora: 1.1 } // rad/s about the vertical axis: Glacial Rush spins fastest

export function PowerOrbs({ sim }) {
  const { group, parts } = useMemo(() => {
    const group = new Object3D()
    const parts = {}
    for (const type of POWER_TYPES) {
      const { core, aura } = build(type)
      const coreMat = new MeshBasicMaterial({ vertexColors: true, toneMapped: false })
      const auraMat = new MeshBasicMaterial({ color: POWER_ACCENT[type], transparent: true, opacity: type === 'aurora' ? 0.34 : 0.72, blending: AdditiveBlending, depthWrite: false, toneMapped: false })
      const coreMesh = new InstancedMesh(core, coreMat, POWER.pool)
      const auraMesh = new InstancedMesh(aura, auraMat, POWER.pool)
      for (const m of [coreMesh, auraMesh]) { m.frustumCulled = false; m.count = 0; m.visible = false; group.add(m) }
      parts[type] = { coreMesh, auraMesh }
    }
    return { group, parts }
  }, [])
  const tmp = useMemo(() => new Object3D(), [])
  useEffect(() => () => Object.values(parts).forEach(({ coreMesh, auraMesh }) => { for (const m of [coreMesh, auraMesh]) { m.geometry.dispose(); m.material.dispose() } }), [parts])

  useFrame(({ clock }) => {
    const s = sim.current
    const t = clock.elapsedTime
    const n = { magnet: 0, shield: 0, rush: 0, aurora: 0 }
    for (const p of s.powerOrbs) {
      const ahead = p.dist - s.dist
      if (!p.active || ahead > DRAW_AHEAD || ahead < -1.2) continue
      const { coreMesh, auraMesh } = parts[p.type]
      const i = n[p.type]++
      const pop = p.taken ? Math.min(1, p.takenT / 0.3) : 0
      const grow = 1.3 * (p.taken ? (1 + pop * 0.7) * (1 - pop) : 1 + 0.06 * Math.sin(t * 4 + p.id)) // a little larger than a standard orb, so it reads from afar
      const y = p.y + Math.sin(t * 2.2 + p.id * 1.7) * 0.1 + pop * 0.8 // floats and bobs; a collected one rises while it fades
      const spin = t * SPIN[p.type] + p.id
      tmp.position.set(p.x, y, -ahead)
      tmp.rotation.set(p.type === 'rush' ? 0.35 : 0, spin, 0)
      tmp.scale.setScalar(Math.max(0.001, grow))
      tmp.updateMatrix(); coreMesh.setMatrixAt(i, tmp.matrix)
      tmp.rotation.set(0.25, -spin * 0.7, p.type === 'shield' ? 0.2 : 0) // the aura turns the other way, a little tilted
      tmp.scale.setScalar(Math.max(0.001, grow * (p.type === 'rush' ? 1 + 0.15 * Math.sin(t * 9 + p.id) : 1)))
      tmp.updateMatrix(); auraMesh.setMatrixAt(i, tmp.matrix)
    }
    for (const type of POWER_TYPES) {
      const { coreMesh, auraMesh } = parts[type]
      coreMesh.count = auraMesh.count = n[type]
      coreMesh.visible = auraMesh.visible = n[type] > 0
      coreMesh.instanceMatrix.needsUpdate = auraMesh.instanceMatrix.needsUpdate = true
    }
  })
  return <primitive object={group} />
}
