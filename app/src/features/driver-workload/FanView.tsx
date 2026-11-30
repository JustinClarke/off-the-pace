// Fan view of the Driver Workload page: who topped the measures, one ranked bar list for the chosen measure, then
// what each measure means.
import { useState } from 'react'
import { ChoiceChips, FanSection, InfoDisclosure, RankedBars, Takeaway, joinNames, plural, rankBy, useDriverNames, type BarItem, type Stat } from '../../ui/fan'
import { useFavouriteDriver } from '../../state/favouriteDriver'
import type { WorkloadRow } from './queries'
import { MIN_LAPS, measureLeaders, measuresFor, workloadTakeaway, type MeasureKey } from './fanTakeaway'

export default function DriverWorkloadFanView({ rows, season }: { rows: WorkloadRow[]; season: number }) {
  const names = useDriverNames()
  const { isFavourite } = useFavouriteDriver()
  const [key, setKey] = useState<MeasureKey>('traffic')
  const measures = measuresFor(rows)
  const measure = measures.find((m) => m.key === key)!
  const t = workloadTakeaway(rows, season, names.full)

  const stats: Stat[] = measureLeaders(rows).flatMap(({ measure: m, outcome }) => {
    if (outcome.kind !== 'clear' && outcome.kind !== 'single' && outcome.kind !== 'tie') return []
    const leaders = outcome.kind === 'tie' ? outcome.tied : [outcome.leader]
    const who = leaders.length > 2 ? `${leaders.length} drivers level` : joinNames(leaders.map((r) => names.short(r.driver_id)))
    return [{ label: m.tile ?? `Most: ${m.label.toLowerCase()}`, value: m.format(m.value(leaders[0])!), hint: who }]
  })

  const items: BarItem[] = rankBy(rows, measure.value, 'higher').map((r) => {
    const v = measure.value(r)!
    return {
      id: r.driver_id,
      label: names.full(r.driver_id),
      sublabel: plural(r.total_laps, 'lap'),
      value: v,
      valueLabel: measure.format(v),
      highlight: isFavourite(r.driver_id),
    }
  })

  return (
    <div className="flex flex-col gap-6">
      <Takeaway headline={t.headline} detail={t.detail} estimate thin={t.thin} stats={stats} />
      <ChoiceChips label="Show" value={key} onChange={setKey} options={measures.map((m) => ({ value: m.key, label: m.label }))} />
      <FanSection title={measure.title} subtitle={measure.subtitle}>
        {key === 'push' ? (
          <RankedBars key={key} items={items} label={`${measure.title}, ${season}`} scale="diverging" ends={['slower than earlier', 'faster than earlier']} />
        ) : (
          <RankedBars key={key} items={items} label={`${measure.title}, ${season}`} />
        )}
      </FanSection>
      <InfoDisclosure label="About these numbers">
        <div className="flex flex-col gap-2">
          <p>
            Only normal racing laps count. The first three laps on a set of tyres are left out, as are safety car, restart,
            driver mistake and poor-conditions laps. A driver needs at least {MIN_LAPS} counted laps in the season.
          </p>
          <p>
            Traffic means the gap to the car ahead was under 1.5 seconds in the middle part of the lap. Tyre age counts laps
            already on the tyres, and long runs can be the team's choice as much as the driver's. A "giving up" flag is the
            model spotting a sudden slow lap on worn tyres. Pushing compares each lap with the earlier laps on the same
            tyres, so tyre wear also pulls it down.
          </p>
          <p>
            Car, team strategy and race position all affect these numbers. They describe the season a driver had; they do
            not rank effort or ability.
          </p>
        </div>
      </InfoDisclosure>
    </div>
  )
}
