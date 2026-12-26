// "Your driver" picker: a compact chip on the right of the BreadcrumbBar. Opens a searchable list with the
// selected season's grid first, then everyone else, and a clear option. Icon-only below sm so the bar stays
// tight at 360px. The roster loads only when opened (no engine start just for the chip).
import { isReplayPath } from '../../features/replay/path'
import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { useLocation } from 'react-router-dom'
import { useFilters } from '../../state/FilterContext'
import { useFavouriteDriver } from '../../state/favouriteDriver'
import { groupRoster, useDriverRoster, type RosterDriver } from '../../data/hooks/useDriverRoster'
import { FAVOURITE_COLOR } from '../favourite'

// Rendered outside DataLayout (App.tsx): no data engine, so no roster.
const NO_ENGINE = new Set(['/', '/roadmap', '/how-it-works'])

function Star({ filled }: { filled: boolean }) {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" aria-hidden fill={filled ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round">
      <path d="M12 2.5l2.9 6.3 6.9.7-5.2 4.6 1.5 6.8L12 17.4 5.9 20.9l1.5-6.8L2.2 9.5l6.9-.7z" />
    </svg>
  )
}

export default function FavouriteDriverPicker() {
  const { pathname } = useLocation()
  const { season } = useFilters()
  const { favourite, setFavourite } = useFavouriteDriver()
  const [open, setOpen] = useState(false)
  const [q, setQ] = useState('')
  const root = useRef<HTMLDivElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const panelId = useId()
  const { data: roster = [], isLoading, error } = useDriverRoster(open)
  const { grid, others } = useMemo(() => groupRoster(roster, season, q), [roster, season, q])

  useEffect(() => {
    if (!open) return
    input.current?.focus()
    const onDown = (e: MouseEvent) => { if (root.current && !root.current.contains(e.target as Node)) setOpen(false) }
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false) }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    return () => { document.removeEventListener('mousedown', onDown); document.removeEventListener('keydown', onKey) }
  }, [open])

  if (NO_ENGINE.has(pathname) || isReplayPath(pathname)) return null

  const pick = (code: string | null) => { setFavourite(code); setOpen(false); setQ('') }
  const first = grid[0] ?? others[0]

  const row = (d: RosterDriver) => (
    <li key={d.code}>
      <button
        type="button"
        onClick={() => pick(d.code)}
        aria-pressed={d.code === favourite}
        className={`flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-[13px] transition-colors hover:bg-[rgb(var(--color-border)/0.5)] ${d.code === favourite ? 'font-semibold' : ''}`}
      >
        <span className="w-9 shrink-0 font-mono text-[11px] tracking-wider text-muted">{d.code}</span>
        <span className="min-w-0 flex-1 truncate">{d.display}</span>
        {d.code === favourite && <span style={{ color: FAVOURITE_COLOR }}><Star filled /></span>}
      </button>
    </li>
  )

  const heading = 'px-2 pb-1 pt-2 font-mono text-[9px] font-medium uppercase tracking-[0.18em] text-muted'

  return (
    <div ref={root} className="relative shrink-0">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        aria-label={favourite ? `Your driver: ${favourite}. Change` : 'Pick your driver'}
        className="inline-flex h-7 items-center gap-1.5 rounded-full border border-border px-2 text-[12px] text-muted transition-colors hover:text-[rgb(var(--color-text))] sm:px-2.5"
        style={favourite ? { color: FAVOURITE_COLOR, borderColor: 'rgb(var(--color-favourite) / 0.5)' } : undefined}
      >
        <Star filled={favourite !== null} />
        <span className="hidden font-mono text-[11px] font-semibold tracking-wider sm:inline">
          {favourite ?? 'Your driver'}
        </span>
      </button>
      {open && (
        <div
          id={panelId}
          role="dialog"
          aria-label="Pick your driver"
          className="absolute right-0 top-9 z-40 w-[min(20rem,calc(100vw-2rem))] rounded-xl border border-border bg-[rgb(var(--color-bg))] p-2 shadow-xl"
        >
          <input
            ref={input}
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter' && first) pick(first.code) }}
            placeholder="Search drivers"
            aria-label="Search drivers"
            className="h-8 w-full rounded-md border border-border bg-surface px-2.5 text-[13px] focus:outline-none focus-visible:ring-1 focus-visible:ring-[rgb(var(--color-accent))]"
          />
          <div className="mt-1 max-h-72 overflow-y-auto pr-0.5">
            {isLoading && <p className="px-2 py-3 text-xs text-muted">Loading drivers…</p>}
            {error && <p className="px-2 py-3 text-xs text-muted">Could not load the driver list.</p>}
            {!isLoading && !error && grid.length + others.length === 0 && <p className="px-2 py-3 text-xs text-muted">No driver matches.</p>}
            {grid.length > 0 && (<><p className={heading}>{season} grid</p><ul>{grid.map(row)}</ul></>)}
            {others.length > 0 && (<><p className={heading}>{grid.length ? 'Other drivers' : 'All drivers'}</p><ul>{others.map(row)}</ul></>)}
          </div>
          {favourite && (
            <button
              type="button"
              onClick={() => pick(null)}
              className="mt-1 w-full rounded-md border border-border px-2 py-1.5 text-left text-[12px] text-muted transition-colors hover:text-[rgb(var(--color-text))]"
            >
              Clear your driver ({favourite})
            </button>
          )}
        </div>
      )}
    </div>
  )
}
