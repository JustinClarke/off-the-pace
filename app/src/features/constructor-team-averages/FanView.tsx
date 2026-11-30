// Fan view of the team averages: answer, then a bar per team for the car's estimated part of the lap time.
import {
  FanSection, InfoDisclosure, RankedBars, Takeaway, fasterSlower, fmtCount, joinNames, rankBy, signTone, teamName,
  type BarItem,
} from '../../ui/fan'
import { constructorColor } from '../../ui/compound'
import type { TeamAverageEntry } from './transform'
import { TIE_S, teamAverageTakeaway } from './fanTakeaway'

export default function TeamAveragesFanView({ entries, season }: { entries: TeamAverageEntry[]; season: number }) {
  const t = teamAverageTakeaway(entries, season)
  const rows = rankBy(entries, (e) => e.car_s, 'lower')
  const blank = entries.filter((e) => e.car_s === null).map((e) => teamName(e.constructor))

  const items: BarItem[] = rows.map((r) => {
    const car = r.car_s as number
    return {
      id: r.constructor,
      label: teamName(r.constructor),
      sublabel: `${fmtCount(r.constructor_measured_laps_n)} of ${fmtCount(r.laps)} laps measured`,
      value: car,
      valueLabel: fasterSlower(car),
      color: constructorColor(r.constructor),
      tone: signTone(car, 'lower', TIE_S),
    }
  })

  return (
    <div className="flex flex-col gap-6">
      <Takeaway
        headline={t.headline}
        detail={t.detail}
        estimate
        thin={t.thin}
        stats={[
          { label: 'Teams with a reading', value: rows.length, hint: `in ${season}` },
          { label: 'No reading', value: blank.length, hint: 'left blank, not counted as zero' },
        ]}
      />
      {rows.length > 0 && (
        <FanSection
          title={`Which car was quickest in ${season}`}
          subtitle="The car's estimated part of a lap, in seconds against the field. Bar to the left = faster car."
        >
          <RankedBars
            items={items}
            label="Teams ordered by the car's estimated pace against the field"
            scale="diverging"
            ends={['faster', 'slower']}
          />
          {blank.length > 0 && <p className="mt-3 text-[13px] text-muted">No car reading for {joinNames(blank)}.</p>}
        </FanSection>
      )}
      <InfoDisclosure label="About these numbers">
        <div className="flex flex-col gap-2">
          <p>
            A model splits each lap time into parts, one of which is the car. Each team's figure is that part averaged
            within each race, then across the season with every race counting the same, so it is an estimate and not a
            measurement of the machine on its own.
          </p>
          <p>
            Only laps clean enough for the model are used, and only laps with a measured car figure count toward it. Both
            drivers contribute; they are never paired against each other or against drivers in other teams.
          </p>
          <p>
            No likely range is calculated here, so a small gap between two teams may not mean much.
          </p>
        </div>
      </InfoDisclosure>
    </div>
  )
}
