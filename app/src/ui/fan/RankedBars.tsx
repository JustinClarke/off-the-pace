// Fan replacement for RankedTable: one row per item with rank, name, a bar and the value in words.
// 'zero' scale: bars grow from the left (counts, shares, probabilities). 'diverging': bars grow left or right of a
// centre line (signed gaps such as "faster / slower than the field"). Callers pass items already sorted best-first.
// Shows the top `initial` rows with a "Show all" toggle; a highlighted row (your driver) is always shown.
// Rows marked `unranked` (too little data to hold a place) are all shown after the ranked rows, under their own
// heading and with no rank number, on the same bar scale, so a thin sample never reads as first or on the podium.
import { useState, type ReactNode } from 'react'
import { FAVOURITE_COLOR } from '../favourite'
import { toneBar, toneText, type Tone } from './tone'

export interface BarItem {
  id: string
  label: ReactNode
  /** Second line under the name: team, races counted, a tier. */
  sublabel?: ReactNode
  value: number
  /** The value as the reader should see it ("0.32s faster", "41%"). */
  valueLabel: ReactNode
  /** Bar colour. Pass a CSS colour (team colour) or leave unset to use `tone`. */
  color?: string
  tone?: Tone
  /** "Your driver": gold edge and star; always shown even past `initial`. */
  highlight?: boolean
  /** Low-confidence rows: rendered faded with `dimReason` read out. */
  dim?: boolean
  dimReason?: string
  /** Too little data to hold a place: listed separately, after the ranked rows, with no rank number. */
  unranked?: boolean
}

// Below sm the bar drops to its own full-width row under the name and value; from sm it sits between them.
const GRID_RANK = 'grid-cols-[1.5rem_minmax(0,1fr)_auto] sm:grid-cols-[1.5rem_minmax(0,10rem)_minmax(0,1fr)_auto]'
const GRID = 'grid-cols-[minmax(0,1fr)_auto] sm:grid-cols-[minmax(0,10rem)_minmax(0,1fr)_auto]'

export interface RankedBarsProps {
  items: BarItem[]
  /** Accessible name for the list, e.g. "Drivers ranked by wet-weather advantage". */
  label: string
  scale?: 'zero' | 'diverging'
  /** For 'diverging': words under the two ends, e.g. ["faster", "slower"]. Left = negative values. */
  ends?: [string, string]
  initial?: number
  showRank?: boolean
  /** Heading over the `unranked` rows. Say what is thin: "Too few races here to rank". */
  unrankedTitle?: string
}

export default function RankedBars({ items, label, scale = 'zero', ends, initial = 10, showRank = true, unrankedTitle = 'Too little data to rank' }: RankedBarsProps) {
  const [all, setAll] = useState(false)
  const max = Math.max(1e-9, ...items.map((i) => Math.abs(i.value)).filter(Number.isFinite))
  const ranked = items.filter((i) => !i.unranked)
  const unranked = items.filter((i) => i.unranked)
  const head = all ? ranked : ranked.slice(0, initial)
  const extra = all ? [] : ranked.slice(initial).filter((i) => i.highlight)
  const shown = [...head, ...extra]

  const row = (item: BarItem) => {
    const rank = item.unranked ? null : ranked.indexOf(item) + 1
    const pct = Number.isFinite(item.value) ? (Math.abs(item.value) / max) * (scale === 'diverging' ? 50 : 100) : 0
    const barStyle =
      scale === 'diverging'
        ? item.value < 0
          ? { right: '50%', width: `${pct}%` }
          : { left: '50%', width: `${pct}%` }
        : { left: 0, width: `${Math.max(pct, 0.5)}%` }
    return (
      <li
        key={item.id}
        data-highlight={item.highlight || undefined}
        className={[
          'grid items-center gap-x-3 gap-y-1.5 rounded-lg px-1 py-2',
          showRank ? GRID_RANK : GRID,
          item.highlight ? 'bg-[rgb(var(--color-favourite)/0.10)] shadow-[inset_3px_0_0_rgb(var(--color-favourite))]' : '',
          item.dim ? 'opacity-60' : '',
        ].join(' ')}
      >
        {showRank && <span className="row-span-2 self-start pt-0.5 text-right text-[13px] font-semibold tabular-nums text-muted sm:row-span-1 sm:self-center sm:pt-0">{rank}</span>}
        <span className="min-w-0">
          <span className="flex items-center gap-1 text-[14px] font-medium leading-snug text-[rgb(var(--color-text))]">
            {item.highlight && <span aria-label="Your driver" style={{ color: FAVOURITE_COLOR }}>★</span>}
            <span className="min-w-0 break-words">{item.label}</span>
          </span>
          {(item.sublabel || item.dim) && (
            <span className="block break-words text-[12px] leading-snug text-muted">
              {item.sublabel}
              {item.dim && item.dimReason ? <>{item.sublabel ? ' · ' : ''}{item.dimReason}</> : null}
            </span>
          )}
        </span>
        <span className={`relative row-start-2 h-3 rounded-full bg-[rgb(var(--color-text)/0.06)] col-span-2 sm:row-start-1 sm:col-span-1 ${showRank ? 'col-start-2 sm:col-start-3' : 'col-start-1 sm:col-start-2'}`} aria-hidden>
          {scale === 'diverging' && <span className="absolute inset-y-[-3px] left-1/2 w-px bg-[rgb(var(--color-text)/0.25)]" />}
          <span
            className={`absolute inset-y-0 rounded-full transition-[width] duration-500 ease-out motion-reduce:transition-none ${item.color ? '' : toneBar(item.tone)}`}
            style={{ ...barStyle, ...(item.color ? { backgroundColor: item.color } : {}) }}
          />
        </span>
        <span className={`row-start-1 whitespace-nowrap text-right text-[13px] font-semibold tabular-nums ${showRank ? 'col-start-3 sm:col-start-4' : 'col-start-2 sm:col-start-3'} ${toneText(item.tone)}`}>{item.valueLabel}</span>
      </li>
    )
  }

  return (
    <div>
      {scale === 'diverging' && ends && (
        <div aria-hidden className={`mb-1 grid items-end gap-x-3 text-[12px] text-muted ${showRank ? GRID_RANK : GRID}`}>
          {showRank && <span />}
          <span className={`flex justify-between gap-2 ${showRank ? 'col-start-2' : 'col-start-1'} col-span-2 sm:col-span-1 ${showRank ? 'sm:col-start-3' : 'sm:col-start-2'}`}>
            <span>← {ends[0]}</span><span className="text-right">{ends[1]} →</span>
          </span>
        </div>
      )}
      {shown.length > 0 && (
        <ol aria-label={label} className="flex flex-col">{shown.map(row)}</ol>
      )}
      {ranked.length > initial && (
        <button
          type="button"
          onClick={() => setAll((v) => !v)}
          aria-expanded={all}
          className="mt-2 inline-flex h-10 items-center rounded-lg px-3 text-[13px] font-medium text-accent transition-colors hover:bg-[rgb(var(--color-accent)/0.08)]"
        >
          {all ? `Show top ${initial}` : `Show all ${ranked.length}`}
        </button>
      )}
      {unranked.length > 0 && (
        <div className={shown.length > 0 ? 'mt-4 border-t border-dashed border-border pt-3' : ''}>
          <p className="mb-1 px-1 text-[13px] font-semibold text-[rgb(var(--color-text))]">{unrankedTitle}</p>
          <ul aria-label={unrankedTitle} className="flex flex-col">{unranked.map(row)}</ul>
        </div>
      )}
    </div>
  )
}
