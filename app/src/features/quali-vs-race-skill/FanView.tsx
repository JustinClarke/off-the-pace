// Fan view of the Saturday-or-Sunday page: the answer, one diverging bar per driver, then the caveats.
import { FanLoading, FanSection, InfoDisclosure, RankedBars, Takeaway, fmtSeconds, plural, useDriverNames, type BarItem } from '../../ui/fan'
import { useQuery } from '../../data/hooks/useQuery'
import './fanQueries'
import type { FanWeekendRow } from './fanQueries'
import { useFavouriteDriver } from '../../state/favouriteDriver'
import type { TransformResult } from './transform'
import { MIN_WEEKENDS, leanLabel, leans, oneWeekendDrivers, qualiRaceTakeaway } from './fanTakeaway'

const SATURDAY = '#60a5fa'
const SUNDAY = '#f97316'

export default function QualiVsRaceFanView({ result, season }: { result: TransformResult; season: number }) {
  const names = useDriverNames()
  const { isFavourite } = useFavouriteDriver()
  const weekends = useQuery<FanWeekendRow[]>('quali-vs-race.fan-weekends', { season })
  const rows = leans(result.points, oneWeekendDrivers(weekends.data ?? [], result.deltaThreshold))
  const t = qualiRaceTakeaway(rows, result.deltaThreshold, season, names.full)
  const eligible = rows.filter((r) => r.weekends >= MIN_WEEKENDS && !r.oneOff)
  const clearSunday = eligible.filter((r) => r.sunday_s > result.deltaThreshold).length
  const clearSaturday = eligible.filter((r) => r.sunday_s < -result.deltaThreshold).length
  const bar = fmtSeconds(result.deltaThreshold)

  const items: BarItem[] = rows.map((r) => ({
    id: r.driver_id,
    label: names.full(r.driver_id),
    sublabel: plural(r.weekends, 'weekend'),
    // No bar for an unranked row: an outlier would squash everyone else's bar.
    value: r.oneOff ? 0 : r.sunday_s,
    valueLabel: leanLabel(r.sunday_s),
    color: r.sunday_s >= 0 ? SUNDAY : SATURDAY,
    highlight: isFavourite(r.driver_id),
    unranked: r.weekends < MIN_WEEKENDS || r.oneOff,
  }))

  // The answer waits for the weekend figures, so it never names someone and then takes it back.
  if (weekends.isLoading) return <FanLoading />

  return (
    <div className="flex flex-col gap-6">
      <Takeaway
        headline={t.headline}
        detail={t.detail}
        estimate
        thin={t.thin}
        stats={[
          { label: 'Sunday specialists', value: clearSunday, hint: `more than ${bar} a lap from typical` },
          { label: 'Saturday specialists', value: clearSaturday, hint: `more than ${bar} a lap from typical` },
          { label: 'Drivers compared', value: eligible.length, hint: `${MIN_WEEKENDS}+ weekends in ${season}` },
        ]}
      />
      <FanSection
        title="Who leans to Saturday, who leans to Sunday"
        subtitle="Seconds a lap against the typical driver. Bar to the right = relatively better in the race; to the left = relatively better in qualifying."
      >
        <RankedBars
          items={items}
          label={`Drivers ordered from the strongest Sunday lean to the strongest Saturday lean, ${season}`}
          scale="diverging"
          ends={['better on Saturday', 'better on Sunday']}
          initial={items.length}
          showRank={false}
          unrankedTitle="One extreme weekend decides these, so they are not ranked"
        />
      </FanSection>
      <InfoDisclosure label="About these numbers">
        <div className="flex flex-col gap-2">
          <p>
            The model estimates how much pace each driver adds or loses in qualifying and in the race, after allowing for
            the car, tyres, fuel, traffic and conditions it can account for. The gap between the two shows which day suits
            a driver more. It says nothing about who is faster overall.
          </p>
          <p>
            Qualifying and race laps are measured against different reference points, so almost every driver's raw gap
            leans the same way. Each driver is therefore compared with the typical (middle) driver of the season.
          </p>
          <p>
            Each figure is an average over the driver's weekends ({MIN_WEEKENDS} at least), so one unusual weekend can
            move it, most of all for a driver with only a few. When taking out a single weekend would move a driver's
            figure by more than {bar}, it is listed apart and not named. These are estimates, and small differences should
            not be read as a real gap.
          </p>
        </div>
      </InfoDisclosure>
    </div>
  )
}
