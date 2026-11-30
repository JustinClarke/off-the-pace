// "Your driver": a remembered favourite driver (3-letter code). A tiny external store like viewMode, so the
// picker, the breadcrumb bar and every chart stay in sync without a provider. Persisted through preferences
// (try/catch-guarded: without storage it still works for the session). Never written to the URL.
import { useSyncExternalStore } from 'react'
import { preferences } from './preferences'

const CODE = /^[A-Z]{3}$/

/** A valid driver code, else null. Stored values are untrusted. */
export function normaliseDriverCode(v: unknown): string | null {
  return typeof v === 'string' && CODE.test(v) ? v : null
}

let current: string | null = null
let loaded = false
const listeners = new Set<() => void>()

function load() {
  if (loaded) return
  loaded = true
  try { current = normaliseDriverCode(preferences.favouriteDriver) } catch { current = null }
}

function emit() { listeners.forEach((l) => l()) }
function subscribe(l: () => void) { listeners.add(l); return () => { listeners.delete(l) } }

export function getFavouriteDriver(): string | null { load(); return current }

/** Set the favourite; an invalid code or null clears it. */
export function setFavouriteDriver(code: string | null): void {
  load()
  current = normaliseDriverCode(code)
  try { preferences.favouriteDriver = current } catch { /* no storage */ }
  emit()
}

export function clearFavouriteDriver(): void { setFavouriteDriver(null) }

/** True when `id` is the favourite. Pure: pass the favourite you already read. */
export function isFavouriteOf(favourite: string | null, id: unknown): boolean {
  return favourite !== null && typeof id === 'string' && id === favourite
}

/** Tests only: drop the in-memory cache so the next read re-reads storage. */
export function resetFavouriteDriverCache(): void { current = null; loaded = false; emit() }

export interface FavouriteDriver {
  favourite: string | null
  isFavourite: (id: unknown) => boolean
  setFavourite: (code: string | null) => void
}

/** The one hook every page uses: the favourite code, an isFavourite(id) test, and a setter. */
export function useFavouriteDriver(): FavouriteDriver {
  const favourite = useSyncExternalStore(subscribe, getFavouriteDriver, () => null)
  return { favourite, isFavourite: (id) => isFavouriteOf(favourite, id), setFavourite: setFavouriteDriver }
}

/**
 * Initial driver for a page selector: the explicit URL value wins, else the favourite when it is one of the
 * drivers on offer, else the fallback. Never writes anything to the URL.
 */
export function pickDriver(urlValue: string | null | undefined, favourite: string | null, available: readonly string[], fallback: string | null = null): string | null {
  if (urlValue) return urlValue
  if (favourite !== null && available.includes(favourite)) return favourite
  return fallback
}
