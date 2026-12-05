// The northern lights (7.5): one wide plane in the sky with a small additive shader (three wavy curtains of light with fine rays, green to violet).
// One draw call, hidden (no draw at all) while the aurora is dark. Driven by sim.auroraIntensity (sim/weather.js): it rises in the twilight, is always
// a little there in the aurora worlds, and brightens while the Aurora Multiplier runs. Reduce motion: dimmer, and the curtains hold still.
import { useFrame } from '@react-three/fiber'
import { useEffect, useMemo } from 'react'
import { AdditiveBlending, Mesh, PlaneGeometry, ShaderMaterial } from 'three'
import { auroraShown } from '../sim/weather.js'

const DISTANCE = 495 // just in front of the painted horizon (scene/Backdrop.jsx, 520 m)
const WIDTH = 1500, HEIGHT = 320

export function Aurora({ sim, reduceMotion }) {
  const { mesh, material } = useMemo(() => {
    const material = new ShaderMaterial({
      transparent: true, depthWrite: false, blending: AdditiveBlending, fog: false, toneMapped: false,
      uniforms: { uTime: { value: 0 }, uIntensity: { value: 0 } },
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: /* glsl */`
        varying vec2 vUv; uniform float uTime; uniform float uIntensity;
        void main() {
          vec2 p = vUv; vec3 c = vec3(0.0);
          for (int i = 0; i < 3; i++) {
            float fi = float(i);
            float wave = sin(p.x * (6.0 + fi * 3.0) + fi * 1.7 + uTime * (0.15 + 0.05 * fi) + sin(p.x * 3.0 + fi) * 1.5) * 0.12;
            float d = abs(p.y - (0.42 + fi * 0.1 + wave));
            float rays = 0.6 + 0.4 * sin(p.x * 46.0 + fi * 3.0 + uTime * 0.5);
            float ribbon = smoothstep(0.26, 0.0, d) * rays;
            vec3 col = mix(vec3(0.15, 1.0, 0.55), vec3(0.55, 0.3, 1.0), clamp(fi * 0.45 + 0.2 * sin(p.x * 5.0), 0.0, 1.0));
            c += col * ribbon * (1.0 - fi * 0.18);
          }
          float edge = smoothstep(0.0, 0.18, p.x) * smoothstep(1.0, 0.82, p.x) * smoothstep(0.0, 0.2, p.y) * smoothstep(1.0, 0.55, p.y);
          gl_FragColor = vec4(c * uIntensity * edge, 1.0);
        }`,
    })
    const mesh = new Mesh(new PlaneGeometry(WIDTH, HEIGHT), material)
    mesh.position.set(0, 215, -DISTANCE); mesh.frustumCulled = false; mesh.renderOrder = -1; mesh.visible = false; mesh.name = 'aurora'
    return { mesh, material }
  }, [])
  useEffect(() => () => { mesh.geometry.dispose(); material.dispose() }, [mesh, material])
  useFrame(({ clock }) => {
    const reduce = reduceMotion.current
    const a = auroraShown(sim.current, reduce)
    mesh.visible = a > 0.01
    if (!mesh.visible) return
    material.uniforms.uIntensity.value = a * 0.9
    material.uniforms.uTime.value = reduce ? 0 : clock.elapsedTime
  })
  return <primitive object={mesh} />
}
