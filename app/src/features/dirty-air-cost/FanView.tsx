// Fan view of Dirty Air Cost: the answer, then a bar per driver (most time lost first), then the caveats.
import { FanSection, InfoDisclosure, RankedBars, Takeaway, plural, useDriverNames, type BarItem } from '../../ui/fan'
import { useFavouriteDriver } from '../../state/favouriteDriver'
import type { DirtyAirResult } from './transform'
import { chargePerLap, dirtyAirTakeaway } from './fanTakeaway'

export default function DirtyAirCostFanView({ result, unmeasured = 0 }: { result: DirtyAirResult[]; unmeasured?: number }) {
  const names = useDriverNames()
  const { isFavourite } = useFavouriteDriver()
  const t = dirtyAirTakeaway(result, names.full)
  const charge = chargePerLap(result)
  const affected = result.filter((r) => r.taxed_laps > 0).length
  const laps = result.reduce((n, r) => n + r.taxed_laps, 0)

  // `result` arrives sorted most time lost first.
  const items: BarItem[] = result.map((r) => ({
    id: r.driver_id,
    label: names.full(r.driver_id),
    sublabel: `${r.taxed_laps} of ${r.total_laps} laps charged`,
    value: r.total_dirty_air_cost_s,
    valueLabel: `${r.total_dirty_air_cost_s.toFixed(1)}s`,
    tone: r.taxed_laps > 0 ? 'bad' : 'neutral',
    highlight: isFavourite(r.driver_id),
  }))

  return (
    <div className="flex flex-col gap-6">
      <Takeaway
        headline={t.headline}
        detail={t.detail}
        estimate
        thin={t.thin}
        stats={[
          ...(charge !== null ? [{ label: 'Cost of one lap', value: `${charge.toFixed(2)}s`, hint: 'charged for each lap spent following' }] : []),
          { label: 'Drivers affected', value: `${affected} of ${result.length}`, hint: 'lost at least some time' },
          { label: 'Laps charged', value: laps, hint: 'added up across all drivers' },
        ]}
      />
      <FanSection
        title="Time lost behind other cars"
        subtitle="Estimated seconds over the whole race. Most time lost at the top; a longer bar is worse."
      >
        <RankedBars items={items} label="Drivers ranked by estimated time lost in dirty air, most first" />
        {unmeasured > 0 && (
          <p className="mt-3 text-[13px] text-muted">
            {plural(unmeasured, 'driver')} {unmeasured === 1 ? 'has' : 'have'} no measured total for this race and {unmeasured === 1 ? 'is' : 'are'} not listed.
          </p>
        )}
      </FanSection>
      <InfoDisclosure label="About these numbers">
        <div className="flex flex-col gap-2">
          <p>
            A car following closely runs in disturbed air, called dirty air, and is slower for it. A lap is charged when the
            driver spent the lap before it less than 1.5 seconds behind the car ahead through the middle third of the lap.
          </p>
          <p>
            Every charged lap gets the same estimated cost. That one figure is used for every circuit and season, although
            measured season by season the cost is not constant (it was highest in 2018). So these totals show how long each
            driver spent following, priced at an average rate. They are not the time a driver would definitely have gained in
            clear air.
          </p>
          <p>
            The first lap on each set of tyres and the lap after a safety car, virtual safety car or red flag are never
            charged. Pit laps and laps run under caution are not scored, so the lap counts can be lower than the race
            distance.
          </p>
          <p>The Lap Air Map page counts dirty-air laps in a different way, so its numbers will not match these.</p>
        </div>
      </InfoDisclosure>
    </div>
  )
}
