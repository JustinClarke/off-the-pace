// Fan view of the what-if championship: answer, then model points per driver with places moved, then caveats.
import {
  FanSection, InfoDisclosure, RankedBars, Takeaway, fmtCount, plural, teamName, useDriverNames, type BarItem,
} from '../../ui/fan'
import { constructorColor } from '../../ui/compound'
import { useFavouriteDriver } from '../../state/favouriteDriver'
import type { ChampionshipEntry } from './transform'
import { MIN_COVERAGE_RACES, championshipTakeaway, movedLabel, placesMoved } from './fanTakeaway'

interface Props {
  data: ChampionshipEntry[]
  coverageWarning: boolean
  season: number
  /** The chosen host constructor id. */
  constructorId: string
}

export default function ChampionshipFanView({ data, coverageWarning, season, constructorId }: Props) {
  const names = useDriverNames()
  const { isFavourite } = useFavouriteDriver()
  const team = teamName(constructorId)
  const t = championshipTakeaway(data, { team, season, coverageWarning }, names.full)
  const rows = [...data].sort((a, b) => b.ghostPoints - a.ghostPoints)
  const most = Math.max(0, ...rows.map((r) => r.racesCounted))
  const scorers = rows.filter((r) => r.ghostPoints > 0).length

  const items: BarItem[] = rows.map((r) => ({
    id: r.driver,
    label: names.full(r.driver),
    sublabel: movedLabel(placesMoved(rows, r)),
    value: r.ghostPoints,
    valueLabel: `${fmtCount(r.ghostPoints)} pts`,
    color: constructorColor(constructorId),
    highlight: isFavourite(r.driver),
    dim: !coverageWarning && r.racesCounted < MIN_COVERAGE_RACES,
    dimReason: `only ${plural(r.racesCounted, 'race')}`,
  }))

  return (
    <div className="flex flex-col gap-6">
      <Takeaway
        headline={t.headline}
        detail={t.detail}
        estimate="What-if estimate"
        thin={t.thin}
        stats={[
          { label: 'Races counted', value: most, hint: 'the most for any one driver' },
          { label: 'Drivers tried', value: rows.length, hint: `each one in the ${team}` },
          { label: 'Would score', value: scorers, hint: 'at least one point in this car' },
        ]}
      />
      <FanSection
        title={`${season} model points, each driver tried in the ${team}`}
        subtitle="One driver at a time, so this is not a table of a single race season. “Up” or “down” compares each driver's place with their place on real finishes in the races counted."
      >
        <RankedBars items={items} label="Drivers ranked by model points in this car" scale="zero" />
      </FanSection>
      <InfoDisclosure label="About these numbers">
        <div className="flex flex-col gap-2">
          <p>
            Each driver is moved into the {team} one at a time and measured against the rest of the grid in their real
            cars, including the {team}'s own drivers. The model finishing place is one plus the number of cars whose real
            race pace was quicker.
          </p>
          <p>
            Points here cover only the top ten, only the races that could be modelled for each driver, and no sprint or
            bonus points. Real finishes are scored the same way, so neither column matches the official championship
            table.
          </p>
          <p>
            Races without enough data are left out, not filled in. Drivers can have different numbers of races counted,
            which affects season totals.
          </p>
        </div>
      </InfoDisclosure>
    </div>
  )
}
