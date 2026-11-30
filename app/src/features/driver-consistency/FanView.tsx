// Fan view of the Driver Consistency page: the steadiest driver of the season, one bar per driver (shorter = steadier),
// then the caveats. The per-race scatter stays in Engineer view.
import { FanSection, InfoDisclosure, RankedBars, Takeaway, fasterSlower, fmtCount, fmtSeconds, joinNames, plural, teamName, useDriverNames, type BarItem, type Stat } from '../../ui/fan'
import { useFavouriteDriver } from '../../state/favouriteDriver'
import type { TransformResult } from './transform'
import { MIN_RACES, aggregateByDriver, consistencyTakeaway, spreadLeader } from './fanTakeaway'

export default function DriverConsistencyFanView({ result, season }: { result: TransformResult; season: number }) {
  const names = useDriverNames()
  const { isFavourite } = useFavouriteDriver()
  const rows = aggregateByDriver(result.points)
  const t = consistencyTakeaway(rows, season, names.full)
  const out = spreadLeader(rows)
  const best = out.kind === 'clear' || out.kind === 'single' ? [out.leader] : out.kind === 'tie' ? out.tied : []
  const leader = out.kind === 'clear' || out.kind === 'single' ? out.leader : undefined

  const stats: Stat[] = leader
    ? [
        { label: 'Races', value: leader.races, hint: `counted for ${names.short(leader.driver_id)}` },
        { label: 'Clean laps', value: fmtCount(leader.laps), hint: 'laps behind the figure' },
        { label: 'Pace against the model', value: fasterSlower(leader.mean_s), hint: 'a lap on average: speed, a separate thing from steadiness' },
      ]
    : []

  // Drivers with too few races are listed apart, with no rank.
  const items: BarItem[] = rows.map((r) => ({
    id: r.driver_id,
    label: names.full(r.driver_id),
    sublabel: `${plural(r.races, 'race')} · ${joinNames(r.teams.map(teamName))}`,
    value: r.spread_s,
    valueLabel: fmtSeconds(r.spread_s),
    tone: best.includes(r) ? 'good' : 'neutral',
    highlight: isFavourite(r.driver_id),
    unranked: r.races < MIN_RACES,
  }))

  return (
    <div className="flex flex-col gap-6">
      <Takeaway headline={t.headline} detail={t.detail} estimate thin={t.thin} stats={stats} />
      <FanSection
        title={`Who was the steadiest in ${season}`}
        subtitle="How much lap times typically varied within a race. Shorter bar = steadier."
      >
        <RankedBars
          items={items}
          label={`Drivers ranked by lap-to-lap consistency in ${season}, steadiest first`}
          unrankedTitle={`Too few races to rank (fewer than ${MIN_RACES})`}
        />
      </FanSection>
      <InfoDisclosure label="About these numbers">
        <div className="flex flex-col gap-2">
          <p>
            For every lap a model estimates what to expect from the car, tyres, fuel, traffic and conditions. What is left
            over is compared lap to lap within each race. The season figure averages those race figures, giving races with
            more clean laps more weight.
          </p>
          <p>
            A race needs at least 10 clean laps to count: rain, mistake, poor-conditions and otherwise corrected laps are
            left out. A driver needs at least {MIN_RACES} races to be named the most consistent.
          </p>
          <p>
            This is an estimate. Anything the model misses, such as damage, team orders or a changing track, can show up as
            inconsistency. It says nothing about qualifying, and a steady driver can still be a slow one.
          </p>
        </div>
      </InfoDisclosure>
    </div>
  )
}
