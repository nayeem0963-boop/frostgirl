// High-contrast obstacles (7.7): how obstacles are drawn so they stand out from snow, ice and sky at every time of day. Pure numbers; scene/Obstacles.jsx applies them.
// By day the snow is the brightest thing on screen, so obstacles go darker and take a warm amber glow; as the evening comes the snow and sky darken and the glow carries
// them instead (more emission, a lighter body), so they are never the same brightness and hue as what is behind them. Normal look: the original ice-blue glow.
const lerp = (a, b, t) => a + (b - a) * Math.min(1, Math.max(0, t))

/** `night` 0..1 (sim.lightingT). Returns the body brightness (multiplies the vertex colours), the emissive colour and strength, and the footprint's size and strength. */
export function obstacleLook(high, night = 0) {
  if (!high) return { body: 1, emissive: '#2f78b8', glow: 0.5, footprint: 1, footprintAlpha: 1 }
  return { body: lerp(0.2, 0.3, night), emissive: '#ff9a14', glow: lerp(0.72, 0.95, night), footprint: 1.3, footprintAlpha: 1 }
}

/** Relative luminance of an sRGB hex (WCAG), for tests and for checking a look against a background. */
export function luminance(hex) {
  const n = parseInt(hex.slice(1), 16)
  const f = (c) => { const v = c / 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4 }
  return 0.2126 * f((n >> 16) & 255) + 0.7152 * f((n >> 8) & 255) + 0.0722 * f(n & 255)
}
