// Fan view of the ratings timeline: who peaked highest, then the existing line chart (reused unchanged) for the top
// peaks and your driver, with a named key under it. The career-span selector stays Engineer-only.
import { FanSection, InfoDisclosure, Takeaway, fmtSeconds, plural, useDriverNames } from '../../ui/fan'
import { useFavouriteDriver } from '../../state/favouriteDriver'
import { FAVOURITE_COLOR } from '../../ui/favourite'
import EraRatingsTimelineChart from './EraRatingsTimelineChart'
import { lineColor } from './colors'
import type { TransformResult } from './transform'
import { TOP_N, gapWords, peakTakeaway, type Peak } from './fanTakeaway'

interface Props {
  result: TransformResult
  peaks: Peak[]
  selected: string[]
  extra: string
  onExtra: (driverId: string) => void
  showRange: boolean
  onShowRange: (show: boolean) => void
}

export default function EraRatingsFanView({ result, peaks, selected, extra, onExtra, showRange, onShowRange }: Props) {
  const names = useDriverNames()
  const { isFavourite } = useFavouriteDriver()
  const t = peakTakeaway(peaks, names.full)
  const [first, last] = result.seasonRange
  // Colours follow the series order of the shown drivers, so the chart and the key agree.
  const colours = new Map(result.series.filter((s) => selected.includes(s.driver_id)).map((s, i) => [s.driver_id, lineColor(i)]))
  const colourOf = (id: string) => colours.get(id) ?? '#94a3b8'
  const shown = peaks.filter((p) => selected.includes(p.driver_id))
  const addable = peaks
    .map((p) => p.driver_id)
    .filter((id) => id === extra || !selected.includes(id))
    .sort((a, b) => names.full(a).localeCompare(names.full(b)))
  const [top, next] = peaks

  return (
    <div className="flex flex-col gap-6">
      <Takeaway
        eyebrow="Who peaked highest"
        headline={t.headline}
        detail={t.detail || undefined}
        estimate
        thin={t.thin}
        stats={top ? [
          { label: 'Highest peak', value: fmtSeconds(top.rating_s), hint: `a lap ${top.rating_s < 0 ? 'ahead of' : 'behind'} the teammate, ${names.short(top.driver_id)} ${top.season}` },
          ...(next ? [{ label: 'Next best', value: fmtSeconds(next.rating_s), hint: `a lap ${next.rating_s < 0 ? 'ahead of' : 'behind'} the teammate, ${names.short(next.driver_id)} ${next.season}` }] : []),
          { label: 'Drivers compared', value: peaks.length, hint: `seasons ${first} to ${last}` },
        ] : undefined}
      />
      <FanSection
        title="How the highest peaks rose and fell"
        subtitle="Gap to the teammate, season by season. Lower on the chart = further ahead; above zero = behind."
      >
        <div className="mb-3 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <label className="flex flex-col gap-1.5">
            <span className="text-[12px] font-medium text-muted">Add a driver to compare</span>
            <select
              value={extra}
              onChange={(e) => onExtra(e.target.value)}
              className="w-full border border-border bg-surface pr-3 text-[rgb(var(--color-text))] sm:w-72"
            >
              <option value="">None</option>
              {addable.map((id) => (
                <option key={id} value={id}>{names.full(id)}</option>
              ))}
            </select>
          </label>
          <label className="flex min-h-[40px] cursor-pointer select-none items-center gap-2 text-[13px] text-muted">
            <input type="checkbox" checked={showRange} onChange={(e) => onShowRange(e.target.checked)} className="h-4 w-4 accent-accent" />
            Show the likely range
          </label>
        </div>
        <div className="-mx-3 sm:mx-0">
          <EraRatingsTimelineChart
            series={result.series}
            selected={selected}
            showCIRibbons={showRange}
            seasonRange={result.seasonRange}
            colorOf={colourOf}
            isFavourite={isFavourite}
          />
        </div>
        <ul aria-label="Drivers on the chart and their best season" className="mt-4 grid gap-x-6 sm:grid-cols-2">
          {shown.map((p) => (
            <li key={p.driver_id} className="flex items-center gap-2.5 border-t border-border py-2">
              <span aria-hidden className="h-3 w-3 shrink-0 rounded-full" style={{ background: colourOf(p.driver_id) }} />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[14px] font-medium text-[rgb(var(--color-text))]">
                  {isFavourite(p.driver_id) && <span aria-label="Your driver" style={{ color: FAVOURITE_COLOR }}>★ </span>}
                  {names.full(p.driver_id)} <span className="font-mono text-[12px] text-muted">{p.driver_id}</span>
                </span>
                <span className="block text-[12px] text-muted">Best season {p.season}, {plural(p.races, 'race')}</span>
              </span>
              <span className="whitespace-nowrap text-[13px] font-semibold tabular-nums text-[rgb(var(--color-text))]">{gapWords(p.rating_s)}</span>
            </li>
          ))}
        </ul>
        <p className="mt-2 text-[12px] leading-snug text-muted">
          Shown to start: the {TOP_N} drivers with the highest peaks, plus your driver if you have picked one.
        </p>
      </FanSection>
      <InfoDisclosure label="About these numbers">
        <div className="flex flex-col gap-2">
          <p>
            For each race we take how far a driver was ahead of or behind their teammate on a typical clean lap, then
            average those over the season. Both cars get the same rule changes, including the big one in 2022, so no
            adjustment between eras is made.
          </p>
          <p>
            A rating moves with the teammate as much as with the driver: a change of teammate can shift a line on its own.
            It does not compare drivers' cars, and it is not a ranking of greatness.
          </p>
          <p>
            Seasons with few races are pulled toward the season's average and have a wider likely range. A season with
            fewer than 5 races cannot be named as a peak at the top of the page. When the likely ranges of the top two
            peaks overlap, the page says it is too close to call.
          </p>
          <p>
            Solid lines are drivers with at least 8 races on each side of 2022; the rest are dashed. This is only context
            and changes no rating. A line joins a driver's seasons even if they missed a year in between.
          </p>
        </div>
      </InfoDisclosure>
    </div>
  )
}
