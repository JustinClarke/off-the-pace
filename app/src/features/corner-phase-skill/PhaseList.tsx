// A narrow ranked list for one corner phase. ui/fan RankedBars switches to a wide four-column row by viewport width,
// which leaves no room for the bar inside a three-column grid, so this keeps the stacked row (name and value, bar
// below) at every width. Bars grow from a centre line: right = quicker than the teammate.
import { useState } from 'react'
import { toneBar, toneText, signTone } from '../../ui/fan'
import { FAVOURITE_COLOR } from '../../ui/favourite'

export interface PhaseItem {
  id: string
  label: string
  /** Seconds a corner against the teammate; negative = quicker. */
  value: number
  valueLabel: string
  highlight?: boolean
}

const TOP = 5

export default function PhaseList({ items, label }: { items: PhaseItem[]; label: string }) {
  const [all, setAll] = useState(false)
  const max = Math.max(1e-9, ...items.map((i) => Math.abs(i.value)))
  const shown = all ? items : items.filter((item, i) => i < TOP || item.highlight)

  return (
    <div>
      <div aria-hidden className="mb-1 flex justify-between gap-2 pl-7 text-[12px] text-muted">
        <span>← slower</span><span>quicker →</span>
      </div>
      <ol aria-label={label} className="flex flex-col">
        {shown.map((item) => {
          const pct = (Math.abs(item.value) / max) * 50
          const tone = signTone(item.value, 'lower')
          return (
            <li
              key={item.id}
              data-highlight={item.highlight || undefined}
              className={`grid grid-cols-[1.25rem_minmax(0,1fr)_auto] items-center gap-x-2 gap-y-1.5 rounded-lg px-1 py-2 ${item.highlight ? 'bg-[rgb(var(--color-favourite)/0.10)] shadow-[inset_3px_0_0_rgb(var(--color-favourite))]' : ''}`}
            >
              <span className="row-span-2 self-start pt-0.5 text-right text-[13px] font-semibold tabular-nums text-muted">{items.indexOf(item) + 1}</span>
              <span className="flex min-w-0 items-center gap-1 text-[14px] font-medium text-[rgb(var(--color-text))]">
                {item.highlight && <span aria-label="Your driver" style={{ color: FAVOURITE_COLOR }}>★</span>}
                <span className="truncate">{item.label}</span>
              </span>
              <span className={`whitespace-nowrap text-right text-[13px] font-semibold tabular-nums ${toneText(tone)}`}>{item.valueLabel}</span>
              <span aria-hidden className="relative col-span-2 col-start-2 h-2.5 rounded-full bg-[rgb(var(--color-text)/0.06)]">
                <span className="absolute inset-y-[-3px] left-1/2 w-px bg-[rgb(var(--color-text)/0.25)]" />
                <span
                  className={`absolute inset-y-0 rounded-full transition-[width] duration-500 ease-out motion-reduce:transition-none ${toneBar(tone)}`}
                  style={item.value < 0 ? { left: '50%', width: `${pct}%` } : { right: '50%', width: `${pct}%` }}
                />
              </span>
            </li>
          )
        })}
      </ol>
      {items.length > TOP && (
        <button
          type="button"
          onClick={() => setAll((v) => !v)}
          aria-expanded={all}
          className="mt-2 inline-flex h-10 items-center rounded-lg px-3 text-[13px] font-medium text-accent transition-colors hover:bg-[rgb(var(--color-accent)/0.08)]"
        >
          {all ? `Show top ${TOP}` : `Show all ${items.length}`}
        </button>
      )}
    </div>
  )
}
