// HUD chips for the power-ups that are running (7.3): an icon inside a ring that empties as the time runs out, and the seconds left under it.
// Drawn from `items` (power.js powerHud); the Shield has no timer (it lasts until it takes a hit) and shows a full ring.
import { POWER_ACCENT, POWER_COLORS, POWER_LABELS } from './power.js'

// The ring colour per type: the sapphire and the deep violet are too dark on the dark HUD, so those two use a lighter shade of themselves.
const RING = { magnet: POWER_COLORS.magnet, shield: '#48cae4', rush: POWER_COLORS.rush, aurora: POWER_ACCENT.aurora }

const ICONS = {
  magnet: <path d="M5 3h4v8a3 3 0 0 0 6 0V3h4v8a7 7 0 0 1-14 0z" />,
  shield: <path d="M12 3l7 3v5c0 5-3.2 8.2-7 10-3.8-1.8-7-5-7-10V6z" />,
  rush: <path d="M13 2L5 13h6l-1 9 8-12h-6z" />,
  aurora: <path d="M12 2l2.2 6.3L21 10l-5 4.2L17.5 21 12 17.3 6.5 21 8 14.2 3 10l6.8-1.7z" />,
}

export function PowerHud({ items }) {
  if (!items.length) return null
  return (
    <ul className="runner-power" aria-label="Active power-ups" data-testid="power-hud">
      {items.map((i) => (
        <li key={i.id} className={`runner-pu${i.seconds !== null && i.seconds <= 2 ? ' ending' : ''}`} data-power={i.id}
          style={{ '--p': i.frac, '--c': RING[i.id] }}
          aria-label={`${POWER_LABELS[i.id]}${i.seconds === null ? ' ready, absorbs one hit' : `, ${i.seconds} seconds left`}`}>
          <span className="runner-pu-ring"><svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" fill="currentColor">{ICONS[i.id]}</svg></span>
          <span className="runner-pu-time" aria-hidden="true">{i.id === 'aurora' ? `×2 ${i.seconds}s` : i.seconds === null ? '1 hit' : `${i.seconds}s`}</span>
        </li>
      ))}
    </ul>
  )
}

/** A gust is coming (1 s of warning) or blowing (2 s): an arrow on the side the wind pushes toward. Plain text and shape, so it needs no animation. */
export function WindCue({ wind }) {
  const right = wind.dir > 0
  return (
    <div className={`runner-wind ${wind.phase}`} data-testid="wind-cue" data-dir={wind.dir} role="status"
      aria-label={`${wind.phase === 'warn' ? 'Wind coming' : 'Wind blowing'}, pushing ${right ? 'right' : 'left'}: steer ${right ? 'left' : 'right'} to hold your line`}>
      {!right && <span className="runner-wind-arrow" aria-hidden="true">‹‹</span>}
      <span>{wind.phase === 'warn' ? 'Wind' : 'Wind!'}</span>
      {right && <span className="runner-wind-arrow" aria-hidden="true">››</span>}
    </div>
  )
}
