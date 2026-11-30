// Fan loading, empty and error states. Loading looks like the page it is about to become (answer card + bars);
// errors say what happened in plain words and keep the technical message one tap away.
import type { ReactNode } from 'react'
import { Link, useLocation } from 'react-router-dom'
import InfoDisclosure from './InfoDisclosure'

export function FanLoading() {
  return (
    <div role="status" aria-live="polite" className="flex flex-col gap-4" data-testid="fan-loading">
      <span className="sr-only">Loading the data in your browser</span>
      <div className="rounded-2xl border border-border bg-surface p-5 sm:p-6">
        <div className="h-3 w-28 animate-pulse rounded bg-[rgb(var(--color-text)/0.08)] motion-reduce:animate-none" />
        <div className="mt-3 h-6 w-4/5 animate-pulse rounded bg-[rgb(var(--color-text)/0.08)] motion-reduce:animate-none" />
        <div className="mt-2 h-4 w-3/5 animate-pulse rounded bg-[rgb(var(--color-text)/0.06)] motion-reduce:animate-none" />
      </div>
      <div className="rounded-2xl border border-border bg-surface p-5 sm:p-6">
        {[92, 80, 71, 64, 52, 40].map((w) => (
          <div key={w} className="flex items-center gap-3 py-2">
            <div className="h-3 w-20 animate-pulse rounded bg-[rgb(var(--color-text)/0.08)] motion-reduce:animate-none" />
            <div className="h-3 animate-pulse rounded-full bg-[rgb(var(--color-text)/0.08)] motion-reduce:animate-none" style={{ width: `${w * 0.6}%` }} />
          </div>
        ))}
        <p className="mt-2 text-[13px] text-muted">Crunching the laps in your browser. The first page can take a few seconds.</p>
      </div>
    </div>
  )
}

/**
 * A way out when a whole page is empty or failed: those states replace the page's pickers, so without this a reader
 * who chose a race with no data would have nowhere to go. Shown only when the address carries a choice to drop.
 */
export function FanStartAgain() {
  const { pathname, search } = useLocation()
  if (!search) return null
  return (
    <Link to={pathname} className="inline-flex h-10 items-center rounded-lg border border-border px-4 text-[14px] font-medium text-[rgb(var(--color-text))] hover:border-[rgb(var(--color-accent))]/60">
      Back to the latest
    </Link>
  )
}

export function FanEmpty({ title = 'Nothing to show for this choice', hint = 'Try another season, race or driver. Some views need races with enough clean laps.', action }: { title?: string; hint?: string; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-2 rounded-2xl border border-dashed border-border px-6 py-12 text-center" data-testid="fan-empty">
      <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden className="text-muted">
        <path d="M5 21V4M5 4h11l-2 4 2 4H5" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
      <p className="text-[15px] font-semibold text-[rgb(var(--color-text))]">{title}</p>
      <p className="max-w-sm text-[14px] text-muted">{hint}</p>
      {action && <div className="mt-2">{action}</div>}
    </div>
  )
}

export function FanError({ error, action }: { error: Error; action?: ReactNode }) {
  return (
    <div className="flex flex-col gap-3 rounded-2xl border border-rose-500/30 bg-rose-500/5 p-5" role="alert" data-testid="fan-error">
      <p className="text-[15px] font-semibold text-[rgb(var(--color-text))]">This view could not load its data</p>
      <p className="text-[14px] text-muted">Reload the page to try again.</p>
      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={() => window.location.reload()} className="inline-flex h-10 items-center rounded-lg bg-[rgb(var(--color-text))] px-4 text-[14px] font-medium text-[rgb(var(--color-bg))]">
          Reload
        </button>
        {action}
      </div>
      <InfoDisclosure label="Technical details">
        <p className="break-words font-mono text-xs">{error.message}</p>
      </InfoDisclosure>
    </div>
  )
}
