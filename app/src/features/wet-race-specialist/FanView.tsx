// Fan view of the Rain King page: answer, then a diverging bar per driver, then the caveats.
// Reference implementation for the Fan design language (_roadmap/_ui/fan-view-plan.md).
import { FanSection, InfoDisclosure, RankedBars, Takeaway, fmtSignedSeconds, plural, signTone, useDriverNames, type BarItem } from '../../ui/fan'
import { useFavouriteDriver } from '../../state/favouriteDriver'
import type { TransformResult } from './transform'
import { RELIABLE_WEIGHT, wetTakeaway } from './fanTakeaway'

export default function WetRaceFanView({ result }: { result: TransformResult }) {
  const names = useDriverNames()
  const { isFavourite } = useFavouriteDriver()
  const rows = [...result.rows].sort((a, b) => b.wet_advantage_s - a.wet_advantage_s)
  const t = wetTakeaway(rows, names.full)
  const specialists = rows.filter((r) => r.tier === 'specialist').length
  const dryPreferred = rows.filter((r) => r.tier === 'dry-preferred').length

  const items: BarItem[] = rows.map((r) => ({
    id: r.driver_id,
    label: names.full(r.driver_id),
    sublabel: `${plural(r.wet_races, 'race')} with rain`,
    value: r.wet_advantage_s,
    valueLabel: fmtSignedSeconds(r.wet_advantage_s),
    tone: signTone(r.wet_advantage_s, 'higher', result.threshold),
    highlight: isFavourite(r.driver_id),
    unranked: r.sample_weight < RELIABLE_WEIGHT,
  }))

  return (
    <div className="flex flex-col gap-6">
      <Takeaway
        headline={t.headline}
        detail={t.detail}
        estimate
        thin={t.thin}
        stats={[
          { label: 'Rain specialists', value: specialists, hint: 'clearly better in races with rain than in dry ones' },
          { label: 'Prefer the dry', value: dryPreferred, hint: 'clearly worse in races with rain' },
          { label: 'Drivers compared', value: rows.length, hint: '4+ races with rain and 5+ without, 2018 to 2025' },
        ]}
      />
      <FanSection
        title="Who does better in races hit by rain"
        subtitle="Seconds a lap against a model teammate, races with rain compared with dry races. Bar to the right = better in the races with rain."
      >
        <RankedBars
          items={items}
          label="Drivers ranked by gain in races with rain"
          scale="diverging"
          ends={['worse with rain', 'better with rain']}
          unrankedTitle="Too few races with rain to rank"
        />
      </FanSection>
      <InfoDisclosure label="About these numbers">
        <p>
          For each race, a driver's laps are set against a model teammate: the real teammate's lap times, adjusted to the
          driver's tyres. A race counts as one with rain if rain was recorded at any point, and even then only the laps
          with no rain recorded are measured. The figure is the driver's average in those races minus their average in dry
          races. It is pulled toward zero for drivers with few races with rain, so a driver with only a handful sits
          closer to the middle; the fewest are listed separately. It depends on who the teammate was. This is an estimate,
          not a verdict on who is the best wet-weather driver.
        </p>
      </InfoDisclosure>
    </div>
  )
}
