// The cosmetic catalogue (Phase 7.6): outfits, boot trails, shield styles and cape colours. Purely a look: none of it touches Aisha's body, her
// collision box, her speed, jump or glide, the generator or the scoring. Items are bought with the stars the missions pay (missions.js); the
// outfits that already opened with level stars and challenge badges (outfits.js) stay exactly as they were.
// `assetKey` is a colour hex (the renderer reads it: scene/Cape.jsx, scene/PowerAuras.jsx, scene/Sparkles.jsx) or, for outfits, the outfit id.
import { OUTFITS, describeOutfits, isOutfitUnlocked, outfitSwatch } from './outfits.js'

/** @typedef {'OUTFIT'|'TRAIL'|'SHIELD_STYLE'|'CAPE_COLOR'} CosmeticCategory */
export const CATEGORIES = ['OUTFIT', 'TRAIL', 'SHIELD_STYLE', 'CAPE_COLOR']
export const CATEGORY_LABEL = { OUTFIT: 'Outfits', TRAIL: 'Boot trails', SHIELD_STYLE: 'Shield styles', CAPE_COLOR: 'Cape colours' }
/** The free default of each equippable category (outfits are equipped through the settings, as before). */
export const DEFAULT_EQUIPPED = { TRAIL: 'trail-none', SHIELD_STYLE: 'shield-ice', CAPE_COLOR: 'cape-none' }

const item = (id, name, category, costStars, assetKey) => ({ id, name, category, costStars, assetKey })

export const COSMETICS = [
  // outfits: the five that open with progress (cost 0, see outfits.js) and two that are bought
  ...OUTFITS.map((o) => item(`outfit-${o.id}`, o.name, 'OUTFIT', o.need.cost ?? 0, o.id)),
  item('trail-none', 'No trail', 'TRAIL', 0, ''),
  item('trail-snow', 'Snow dust', 'TRAIL', 20, '#eaf6ff'),
  item('trail-ember', 'Ember', 'TRAIL', 30, '#ff9f43'),
  item('trail-aurora', 'Aurora', 'TRAIL', 40, '#7cf5c6'),
  item('trail-rose', 'Rose', 'TRAIL', 50, '#ff7eb6'),
  item('shield-ice', 'Ice', 'SHIELD_STYLE', 0, '#7fd6ff'),
  item('shield-gold', 'Gold', 'SHIELD_STYLE', 30, '#ffc94d'),
  item('shield-aurora', 'Aurora', 'SHIELD_STYLE', 40, '#6ff2b4'),
  item('shield-rose', 'Rose', 'SHIELD_STYLE', 50, '#ff8fc2'),
  item('cape-none', 'No cape', 'CAPE_COLOR', 0, ''),
  item('cape-red', 'Red', 'CAPE_COLOR', 15, '#e63946'),
  item('cape-gold', 'Gold', 'CAPE_COLOR', 15, '#ffb703'),
  item('cape-teal', 'Teal', 'CAPE_COLOR', 20, '#2ec4b6'),
  item('cape-violet', 'Violet', 'CAPE_COLOR', 25, '#9b5de5'),
]

export const cosmeticById = (id) => COSMETICS.find((c) => c.id === id) ?? null
const outfitOf = (c) => OUTFITS.find((o) => o.id === c.assetKey)

/**
 * Every item as the Locker shows it: {id, name, category, costStars, unlocked, equipped, assetKey, swatch, state, hint}.
 * `locker` is the saved locker (missions.js), `outfitId` the worn outfit (settings), `progress` the level progress.
 * `state` says what tapping does, so the screen never offers a purchase it cannot make:
 *   'equipped' | 'owned' (tap to equip) | 'buy' (costs stars, she has enough) | 'poor' (costs stars, she has too few: `hint` says how many more) |
 *   'earn' (an outfit that opens with level stars or challenge badges, not with ✦: `hint` says what it needs).
 */
export function describeCosmetics(locker, outfitId, progress, unlockAll = false) {
  const withOwned = { ...progress, owned: locker.owned }
  const needs = Object.fromEntries(describeOutfits(outfitId, withOwned, unlockAll).map((d) => [d.outfit.id, d.need]))
  return COSMETICS.map((c) => {
    let unlocked, equipped
    if (c.category === 'OUTFIT') { unlocked = isOutfitUnlocked(outfitOf(c), withOwned, unlockAll); equipped = c.assetKey === outfitId }
    else { unlocked = c.costStars === 0 || locker.owned.includes(c.id); equipped = locker.equipped[c.category] === c.id }
    // ?unlock=all opens the outfits as before; stars still buy the rest
    unlocked = unlocked || (unlockAll && c.category === 'OUTFIT')
    const earnable = c.category === 'OUTFIT' && c.costStars === 0 // opens with ★ / badges: there is nothing to buy
    const short = Math.max(0, c.costStars - locker.stars)
    const state = equipped ? 'equipped' : unlocked ? 'owned' : earnable ? 'earn' : short > 0 ? 'poor' : 'buy'
    const hint = state === 'earn' ? needs[c.assetKey] : state === 'poor' ? `${short} more ✦` : ''
    return { ...c, unlocked, equipped, state, hint, swatch: c.category === 'OUTFIT' ? outfitSwatch(outfitOf(c)) : c.assetKey || null }
  })
}

/** The colour (hex) an equipped item gives the renderer, or null for "none" (no trail / no cape). */
export const equippedColor = (locker, category) => cosmeticById(locker.equipped[category])?.assetKey || null
