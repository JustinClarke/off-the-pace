// Shared "Your driver" highlight: one colour token, one row class, one marker. Pages call these with
// isFavourite(id) from useFavouriteDriver() instead of styling the favourite ad hoc.
import type { CSSProperties } from 'react'

/** CSS colour for SVG/inline use (gold; defined in styles.css, theme-aware). */
export const FAVOURITE_COLOR = 'rgb(var(--color-favourite))'

/** Row class: tinted background plus a gold left edge and bolder text. Empty string when not the favourite. */
export function favouriteRowClass(isFav: boolean): string {
  return isFav ? 'bg-[rgb(var(--color-favourite)/0.12)] font-semibold shadow-[inset_3px_0_0_rgb(var(--color-favourite))]' : ''
}

/** Chip/button class for a driver chip that is the favourite (ring + gold text). */
export function favouriteChipClass(isFav: boolean): string {
  return isFav ? 'ring-1 ring-[rgb(var(--color-favourite))]' : ''
}

/** Inline style for a label or bar that is the favourite. */
export function favouriteStyle(isFav: boolean): CSSProperties | undefined {
  return isFav ? { color: FAVOURITE_COLOR, fontWeight: 700 } : undefined
}
