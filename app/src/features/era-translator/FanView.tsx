// Fan view of the Era Translator: the biggest margin over a teammate, then one bar per driver, then the caveats.
import { FanSection, InfoDisclosure, RankedBars, Takeaway, fasterSlower, plural, signTone, useDriverNames, type BarItem } from '../../ui/fan'
import { useFavouriteDriver } from '../../state/favouriteDriver'
import type { TransformResult } from './transform'
import { EVEN_S, eraTakeaway } from './fanTakeaway'

export default function EraTranslatorFanView({ result, season }: { result: TransformResult; season: number }) {
  const names = useDriverNames()
  const { isFavourite } = useFavouriteDriver()
  const rows = [...result.rows].sort((a, b) => a.era_adjusted_rating - b.era_adjusted_rating)
  const t = eraTakeaway(rows, season, names.full)
  const clearlyAhead = rows.filter((r) => r.ci_high < 0).length
  const bothEras = rows.filter((r) => r.bridge_driver_anchor_flag).length

  const items: BarItem[] = rows.map((r) => ({
    id: r.driver_id,
    label: names.full(r.driver_id),
    sublabel: `${plural(r.n_races, 'race')}${r.bridge_driver_anchor_flag ? ' · raced both rule eras' : ''}`,
    // The rating is negative when faster; flip it so a bar to the right means faster than the teammate.
    value: -r.era_adjusted_rating,
    valueLabel: fasterSlower(r.era_adjusted_rating),
    tone: signTone(r.era_adjusted_rating, 'lower', EVEN_S),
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
          { label: 'Drivers rated', value: rows.length, hint: `at least 5 races in ${season}` },
          { label: 'Clearly ahead', value: clearlyAhead, hint: 'whole likely range faster than the teammate' },
          { label: 'Both eras', value: bothEras, hint: '8+ races before 2022 and 8+ from 2022 on' },
        ]}
      />
      <FanSection
        title={`Who beat their teammate by the most in ${season}`}
        subtitle="Estimated seconds a lap against their own teammate. Bar to the right = faster than the teammate."
      >
        <RankedBars items={items} label={`Drivers ranked by estimated margin over their teammate in ${season}`} scale="diverging" ends={['slower than teammate', 'faster than teammate']} />
      </FanSection>
      <InfoDisclosure label="About these numbers">
        <div className="flex flex-col gap-2">
          <p>
            In each race the model takes the typical lap-by-lap gap between the two teammates, on laps both drove cleanly,
            then averages those races over the season. Drivers with few races are pulled toward the season average.
          </p>
          <p>
            The same yardstick is used for every season from 2018 to 2025. A rule change moves both teammates alike, so
            nothing is added or taken away for the 2022 rules, and no driver's place changes between a "before" and an
            "after" version. This does not predict how a driver would do in another era's car.
          </p>
          <p>
            A margin over a weak teammate and the same margin over a strong one are different achievements. Use this as an
            estimate, not as a ranking of who is the best driver.
          </p>
        </div>
      </InfoDisclosure>
    </div>
  )
}
