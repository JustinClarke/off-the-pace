// Global season control in the TopBar: a pill with previous / next arrows around a native select (keyboard and
// screen-reader friendly). Writes FilterContext (the ?season= URL param). Hidden where a season means nothing:
// routes outside DataLayout, pillar index pages, and data routes that always show every season.
import { useEffect, useState } from 'react'
import { useLocation } from 'react-router-dom'
import { useFilters } from '../../state/FilterContext'
import { SEASONS } from '../../data/constants'
import { loadManifest } from '../../data/manifest'
import { pillars } from '../../nav/pillars'
import { useSiteMode } from '../../state/viewMode'
import { isReplayPath } from '../../features/replay/path'

// Rendered outside DataLayout (App.tsx): no data engine, no season.
const NON_DATA_ROUTES = new Set(['/', '/roadmap', '/how-it-works'])
// Data routes that always show all seasons.
const NO_SEASON_FILTER = new Set(['/drivers/ratings-timeline', '/ghost-car/standings', '/drivers/wet-race'])

// Fan view only. These pages combine every season, so a picker there would change nothing on screen.
const FAN_NO_SEASON_FILTER = new Set(['/drivers/circuit-affinity', '/constructors/circuits', '/tyre-strategy/recovery', '/ml/metrics'])
// Fan view only. A page that is also a pillar's own path but shows one season, so it needs the picker.
const FAN_SEASON_ROUTES = new Set(['/data-quality'])
// Pillar index pages only list links.
const PILLAR_INDEXES = new Set(pillars.map((p) => p.path))

function showsSeason(pathname: string, fan: boolean): boolean {
  if (isReplayPath(pathname)) return false
  if (fan && FAN_NO_SEASON_FILTER.has(pathname)) return false
  if (fan && FAN_SEASON_ROUTES.has(pathname)) return true
  return !NON_DATA_ROUTES.has(pathname) && !NO_SEASON_FILTER.has(pathname) && !PILLAR_INDEXES.has(pathname)
}

function Chevron({ dir }: { dir: 'left' | 'right' }) {
  return (
    <svg width="12" height="12" viewBox="0 0 12 12" fill="none" aria-hidden>
      <path d={dir === 'left' ? 'M7.5 2.5L4 6l3.5 3.5' : 'M4.5 2.5L8 6l-3.5 3.5'} stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

export default function SeasonPicker() {
  const { season, setSeason } = useFilters()
  const { pathname } = useLocation()
  const fan = useSiteMode() === 'fan'

  // Seasons from the manifest (the static list until it loads).
  const [seasons, setSeasons] = useState<readonly number[]>(SEASONS)
  useEffect(() => {
    loadManifest().then((m) => {
      const list = m.stats?.seasons_list
      if (list && list.length > 0) setSeasons(list)
    }).catch(() => {})
  }, [])

  if (!showsSeason(pathname, fan)) return null

  const sorted = [...seasons].sort((a, b) => a - b)
  const i = sorted.indexOf(season)
  const prev = i > 0 ? sorted[i - 1] : null
  const next = i >= 0 && i < sorted.length - 1 ? sorted[i + 1] : null
  const arrow = 'inline-flex h-7 w-7 items-center justify-center text-muted transition-colors hover:text-[rgb(var(--color-text))] disabled:pointer-events-none disabled:opacity-30'

  return (
    <div className="flex h-8 items-center rounded-full border border-border bg-[rgb(var(--color-bg)/0.6)] pl-3 pr-1 shadow-sm">
      <span className="mr-1 hidden font-mono text-[9px] font-medium uppercase tracking-[0.18em] text-muted sm:inline">Season</span>
      <button type="button" className={arrow} disabled={prev == null} onClick={() => prev != null && setSeason(prev)} aria-label={prev != null ? `Previous season, ${prev}` : 'Previous season'}>
        <Chevron dir="left" />
      </button>
      <label className="relative">
        <span className="sr-only">Season</span>
        <select
          value={season}
          onChange={(e) => setSeason(Number(e.target.value))}
          className="cursor-pointer appearance-none rounded-md bg-transparent px-1 font-mono text-[13px] font-semibold tabular-nums text-[rgb(var(--color-text))] focus:outline-none focus-visible:ring-1 focus-visible:ring-[rgb(var(--color-accent))]"
        >
          {[...sorted].reverse().map((s) => (
            <option key={s} value={s}>{s}</option>
          ))}
        </select>
      </label>
      <button type="button" className={arrow} disabled={next == null} onClick={() => next != null && setSeason(next)} aria-label={next != null ? `Next season, ${next}` : 'Next season'}>
        <Chevron dir="right" />
      </button>
    </div>
  )
}
