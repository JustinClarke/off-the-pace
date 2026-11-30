// Fan view of the Synthetic Teammate page: the biggest edge over the model teammate, a diverging bar per driver,
// then the caveats.
import { FanSection, InfoDisclosure, RankedBars, Takeaway, fasterSlower, plural, signTone, useDriverNames, type BarItem } from '../../ui/fan'
import { useFavouriteDriver } from '../../state/favouriteDriver'
import type { TransformResult } from './transform'
import { EVEN_S, syntheticTakeaway, teammateNames } from './fanTakeaway'

export default function SyntheticTeammateFanView({ result, season }: { result: TransformResult; season: number }) {
  const names = useDriverNames()
  const { isFavourite } = useFavouriteDriver()
  const rows = [...result.points].sort((a, b) => b.avg_skill_proxy_s - a.avg_skill_proxy_s)
  const t = syntheticTakeaway(rows, season, names.full)
  const ahead = rows.filter((r) => r.verdict === 'ahead').length
  const even = rows.filter((r) => r.verdict === 'even').length

  const items: BarItem[] = rows.map((r) => ({
    id: r.driver_id,
    label: names.full(r.driver_id),
    sublabel: `${plural(r.n_races, 'race')} · against ${teammateNames(r.teammate_driver_id, names.short)}`,
    value: r.avg_skill_proxy_s,
    // fasterSlower reads "this minus reference" (negative = faster), the opposite of the model's sign.
    valueLabel: fasterSlower(-r.avg_skill_proxy_s),
    tone: signTone(r.avg_skill_proxy_s, 'higher', EVEN_S),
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
          { label: 'Clearly ahead', value: ahead, hint: 'more than 0.10s a lap faster' },
          { label: 'About even', value: even, hint: 'within 0.10s a lap either way' },
          { label: 'Compared', value: rows.length, hint: `drivers with 3+ races in ${season}` },
        ]}
      />
      <FanSection
        title="Who got the better of their model teammate"
        subtitle="Estimated average seconds a lap. Bar to the right = faster than the model teammate."
      >
        <RankedBars items={items} label={`Drivers ranked by estimated pace against a model teammate in ${season}`} scale="diverging" ends={['slower than model', 'faster than model']} />
      </FanSection>
      <InfoDisclosure label="About these numbers">
        <div className="flex flex-col gap-2">
          <p>
            The model teammate is not a real driver. For each lap, the model takes the real teammate's lap time, allows for
            fuel weight, and adjusts it to the driver's tyre type and tyre age. The gap shown is the average over those laps.
          </p>
          <p>
            Laps where the two drivers' runs on a set of tyres were more than three laps out of step are left out, so
            different pit plans count less. A driver needs at least three races. Each lap also gets a score for how steady
            the comparison was; the figures here are plain averages.
          </p>
          <p>
            It still leans on the real teammate: a strong or weak teammate moves the number, and traffic, damage and team
            choices can too. It is an estimate of relative pace, not a verdict.
          </p>
        </div>
      </InfoDisclosure>
    </div>
  )
}
