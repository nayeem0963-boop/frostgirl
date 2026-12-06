// Orbs of Chi: instanced from public/assets/collectibles/orb_of_chi.glb (2,440 triangles, no textures).
// The mesh is only decoration: collection is decided by the sim (sim.js collectOrbs).
import { useGLTF } from '@react-three/drei'
import { useFrame } from '@react-three/fiber'
import { useEffect, useMemo } from 'react'
import { Box3, IcosahedronGeometry, InstancedMesh, Matrix4, Object3D, Vector3 } from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { ORBS } from '../config.js'

export const ORB_URL = `${import.meta.env.BASE_URL}assets/collectibles/orb_of_chi.glb`

// The GLB's materials are 11-29% opaque (made for a dark background) and vanish against snow, so the runner restyles them:
// a saturated translucent Cyan shell (#4deeea, the Standard Ice orb colour in power.js), a bright core and opaque ice-white crystals, all lit from within.
const STYLE = {
  lambert2: { color: '#4deeea', emissive: '#14c9c4', intensity: 1.15, opacity: 0.6 }, // outer shells: the soft glowing sphere
  lambert4: { color: '#f2ffff', emissive: '#9ff7f2', intensity: 1.6, opacity: 1 }, // core
  lambert3: { color: '#d6fffd', emissive: '#6ff0ea', intensity: 1.0, opacity: 1 }, // crystals
  lambert5: { color: '#ffffff', emissive: '#b5fbf7', intensity: 1.0, opacity: 1 },
}
const SHELL = 'lambert2' // the shell turns slowly; the core and crystals inside turn the other way, a little tilted
function orbMaterial(source) {
  const m = source.clone()
  const st = STYLE[source.name]
  if (st) {
    m.color.set(st.color)
    m.emissive.set(st.emissive)
    m.emissiveIntensity = st.intensity
    m.opacity = st.opacity
    m.transparent = st.opacity < 1
    m.depthWrite = st.opacity >= 1
  }
  m.roughness = 0.25
  m.metalness = 0
  m.envMapIntensity = 0.9
  return m
}

/** The GLB's meshes merged per material, centred and scaled to the collision radius. */
function orbParts(scene) {
  scene.updateWorldMatrix(true, true)
  const box = new Box3().setFromObject(scene)
  const size = box.getSize(new Vector3())
  const centre = box.getCenter(new Vector3())
  const k = (ORBS.radius * 2 * 0.92) / Math.max(size.x, size.y, size.z)
  const normalise = new Matrix4().makeScale(k, k, k).multiply(new Matrix4().makeTranslation(-centre.x, -centre.y, -centre.z))
  const groups = new Map()
  const seenShell = new Set()
  scene.traverse((o) => {
    if (!o.isMesh) return
    // The three nested spheres are ~760 triangles each. Budget: the middle shell shares the outer shell's material and is
    // hidden inside it, so it is skipped; the outer shell and core are rebuilt as low-poly icospheres with the same
    // extents (the mesh is ~30 px on screen). The crystals are kept as authored. 2,440 -> ~560 triangles.
    const sphere = o.geometry.attributes.position.count > 200
    if (sphere && seenShell.has(o.material)) return
    if (sphere) seenShell.add(o.material)
    const source = sphere ? new IcosahedronGeometry(1, o.material.name === 'lambert4' ? 1 : 2) : o.geometry
    const g = (source.index ? source.toNonIndexed() : source.clone()).applyMatrix4(new Matrix4().multiplyMatrices(normalise, o.matrixWorld))
    for (const name of Object.keys(g.attributes)) if (!['position', 'normal'].includes(name)) g.deleteAttribute(name)
    const list = groups.get(o.material) ?? []
    list.push(g)
    groups.set(o.material, list)
  })
  return [...groups].map(([material, list]) => {
    const geometry = mergeGeometries(list)
    list.forEach((g) => g.dispose())
    return { geometry, material: orbMaterial(material), shell: material.name === SHELL }
  })
}

export function Orbs({ sim }) {
  const { scene } = useGLTF(ORB_URL)
  const { group, meshes } = useMemo(() => {
    const group = new Object3D()
    const meshes = orbParts(scene).map(({ geometry, material, shell }) => {
      const m = new InstancedMesh(geometry, material, ORBS.pool)
      m.userData.shell = shell
      m.frustumCulled = false
      m.count = 0
      group.add(m)
      return m
    })
    return { group, meshes }
  }, [scene])
  const tmp = useMemo(() => new Object3D(), [])
  const inner = useMemo(() => new Object3D(), [])
  useEffect(() => () => meshes.forEach((m) => { m.geometry.dispose(); m.material.dispose() }), [meshes])

  useFrame(({ clock }) => {
    const s = sim.current
    const t = clock.elapsedTime
    let n = 0
    for (const o of s.orbs) {
      const ahead = o.dist - s.dist
      if (!o.active || ahead > ORBS.drawAhead || ahead < -1.2) continue // beyond ~55 m an orb is a few pixels; once past Aisha it would loom beside the camera (which sits 5.6 m behind her)
      const pop = o.taken ? o.takenT / ORBS.popTime : 0
      tmp.position.set(o.x, o.y + Math.sin(t * 2.4 + o.id) * 0.06 + pop * 0.9, -(o.dist - s.dist))
      tmp.rotation.set(0, t * 0.7 + o.id, 0) // the shell: slow
      tmp.scale.setScalar(o.taken ? Math.max(0.001, (1 - pop) * 1.25) : 1)
      tmp.updateMatrix()
      inner.position.copy(tmp.position); inner.scale.copy(tmp.scale)
      inner.rotation.set(0.35, -t * 1.5 + o.id, 0.2) // the crystalline core: the other way, tilted
      inner.updateMatrix()
      for (const m of meshes) m.setMatrixAt(n, m.userData.shell ? tmp.matrix : inner.matrix)
      n++
    }
    for (const m of meshes) { m.count = n; m.instanceMatrix.needsUpdate = true }
  })
  return <primitive object={group} />
}

useGLTF.preload(ORB_URL)
