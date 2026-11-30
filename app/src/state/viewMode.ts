// Fan / Engineer view mode. A tiny external store (no provider needed) so the TopBar, Sidebar, breadcrumbs,
// search palette and every FeaturePage stay in sync. There is one control, the top-bar toggle, and one mode for
// the whole site. Earlier builds also stored per-route overrides (a toggle in each page header); that toggle is
// gone, so any stored override is cleared on first load and ignored. Otherwise a user could be stuck on a page in
// a mode they can no longer change. Persists through preferences (try/catch-guarded, so it works without storage).
import { useSyncExternalStore } from 'react'
import { preferences } from './preferences'

export type ViewMode = 'fan' | 'engineer'
export const DEFAULT_MODE: ViewMode = 'fan'

const isMode = (v: unknown): v is ViewMode => v === 'fan' || v === 'engineer'

let site: ViewMode | null = null
let legacyCleared = false
const listeners = new Set<() => void>()

function load() {
  if (site === null) {
    let v: unknown = DEFAULT_MODE
    try { v = preferences.viewMode } catch { /* no storage */ }
    site = isMode(v) ? v : DEFAULT_MODE
  }
  if (!legacyCleared) {
    legacyCleared = true
    // Drop legacy per-route overrides so no page is pinned to a mode the user cannot see or change.
    try {
      const raw = preferences.featureModes
      if (raw && Object.keys(raw).length) preferences.featureModes = {}
    } catch { /* no storage */ }
  }
}

function emit() { listeners.forEach((l) => l()) }
function subscribe(l: () => void) { listeners.add(l); return () => { listeners.delete(l) } }

export function getSiteMode(): ViewMode { load(); return site! }
/** Per-route overrides are retired: always null. Kept so older imports keep compiling. */
export const getFeatureOverride: (path: string) => ViewMode | null = () => { load(); return null }
/** The mode a route renders in. Always the site mode now; the path argument is kept for call-site compatibility. */
export const getEffectiveMode: (path: string) => ViewMode = () => getSiteMode()

export function setSiteMode(mode: ViewMode): void {
  load()
  site = mode
  try { preferences.viewMode = mode } catch { /* no storage */ }
  emit()
}

/** Retired: per-route overrides no longer exist. A no-op kept for compatibility. */
export const setFeatureMode: (path: string, mode: ViewMode | null) => void = () => { /* retired */ }

/** Tests only: drop the in-memory cache so the next read re-reads storage. */
export function resetViewModeCache(): void { site = null; legacyCleared = false; emit() }

export function useSiteMode(): ViewMode {
  return useSyncExternalStore(subscribe, getSiteMode, getSiteMode)
}
/** Retired: always null (see setFeatureMode). */
export const useFeatureOverride: (path: string) => ViewMode | null = () => null
/** Effective mode for a route: the site mode (the path is kept for call-site compatibility). */
export const useEffectiveMode: (path: string) => ViewMode = () =>
  useSyncExternalStore(subscribe, getSiteMode, () => DEFAULT_MODE)
