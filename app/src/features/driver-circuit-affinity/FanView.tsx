// Fan view of the circuit affinity page: pick a driver, get the answer, then their best and worst tracks as bars.
// The driver x circuit heatmap stays Engineer-only. The pick is local state and is never written to the URL.
import { useState } from 'react'
import { FanSection, InfoDisclosure, RankedBars, Takeaway, fmtSeconds, joinNames, plural, useDriverNames, type BarItem } from '../../ui/fan'
import { useFavouriteDriver } from '../../state/favouriteDriver'
import type { CircuitAffinityRow } from './queries'
import { MIN_VISITS, affinityTakeaway, bestAndWorst, defaultDriver, gain } from './fanTakeaway'
import { possessive, shortCircuit } from './circuitNames'

export default function CircuitAffinityFanView({ rows }: { rows: CircuitAffinityRow[] }) {
  const names = useDriverNames()
  const { favourite, isFavourite } = useFavouriteDriver()
  const [picked, setPicked] = useState('')
  const driver = defaultDriver(rows, picked, favourite) ?? ''
  const mine = rows.filter((r) => r.driver_id === driver)
  const who = names.full(driver)
  const t = affinityTakeaway(mine, who)
  const { best, worst } = bestAndWorst(mine)
  const drivers = [...new Set(rows.map((r) => r.driver_id))].sort((a, b) => names.full(a).localeCompare(names.full(b)))
  const top = best[0]
  const bottom = worst[worst.length - 1]
  // Tracks that read the same at two decimals are named together.
  const level = (list: CircuitAffinityRow[], to: CircuitAffinityRow) =>
    joinNames(list.filter((r) => fmtSeconds(gain(r)) === fmtSeconds(gain(to))).map((r) => shortCircuit(r.circuit_name)))

  const items: BarItem[] = [...best, ...worst].map((r) => ({
    id: r.circuit_id,
    label: shortCircuit(r.circuit_name),
    sublabel: plural(r.n_obs, 'visit'),
    value: gain(r),
    valueLabel: `${fmtSeconds(gain(r))} ${gain(r) > 0 ? 'better' : 'worse'}`,
    tone: gain(r) > 0 ? 'good' : 'bad',
  }))

  return (
    <div className="flex flex-col gap-6">
      <label className="flex flex-col gap-1.5">
        <span className="text-[12px] font-medium text-muted">
          Driver{isFavourite(driver) ? ' (your driver)' : ''}
        </span>
        <select
          value={driver}
          onChange={(e) => setPicked(e.target.value)}
          className="w-full border border-border bg-surface pr-3 text-[rgb(var(--color-text))] sm:w-80"
        >
          {drivers.map((id) => (
            <option key={id} value={id}>{names.full(id)}</option>
          ))}
        </select>
      </label>
      <Takeaway
        headline={t.headline}
        detail={t.detail}
        estimate
        thin={t.thin}
        stats={[
          { label: 'Tracks compared', value: mine.length, hint: `visited ${MIN_VISITS} times or more` },
          { label: 'Biggest gain', value: top ? fmtSeconds(gain(top)) : 'none', hint: top ? `a lap better than usual, ${level(best, top)}` : 'no track better than usual', tone: top ? 'good' : undefined },
          { label: 'Biggest drop', value: bottom ? fmtSeconds(gain(bottom)) : 'none', hint: bottom ? `a lap worse than usual, ${level(worst, bottom)}` : 'no track worse than usual', tone: bottom ? 'bad' : undefined },
        ]}
      />
      {items.length > 0 && (
        <FanSection
          title={`Where ${who} does better and worse than usual`}
          subtitle="Up to 5 best and 5 worst tracks, in seconds a lap against their teammate. Bar to the right = better than their own average."
        >
          <RankedBars
            key={driver}
            items={items}
            label={`${possessive(who)} best and worst tracks`}
            scale="diverging"
            ends={['worse than usual', 'better than usual']}
            showRank={false}
          />
        </FanSection>
      )}
      <InfoDisclosure label="About these numbers">
        <div className="flex flex-col gap-2">
          <p>
            In each race we take how far a driver was ahead of or behind their teammate on a typical clean lap. For each
            track we average that over their visits, then compare it with their own average across all tracks. The
            teammate comparison helps allow for the car, but not for everything: a change of teammate can move the numbers.
          </p>
          <p>
            Because each driver is compared with themselves, even someone who usually beats their teammate has tracks
            marked worse than usual. These numbers do not rank one driver against another.
          </p>
          <p>
            Figures for tracks with few visits are pulled toward zero, and tracks with fewer than {MIN_VISITS} visits are
            left out. Most differences are within 0.2s a lap, and a figure from only a couple of visits is a weak estimate.
            All seasons in the data (2018 to 2025) are combined.
          </p>
        </div>
      </InfoDisclosure>
    </div>
  )
}
