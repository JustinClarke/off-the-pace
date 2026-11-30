// Fan view of "The car, unmasked": answer, then each team's estimated gap to the fastest car, then caveats.
import {
  FanSection, InfoDisclosure, RankedBars, Takeaway, fmtSeconds, isNum, joinNames, plural, rankBy, teamName,
  type BarItem,
} from '../../ui/fan'
import { constructorColor } from '../../ui/compound'
import type { PaceMode } from './queries'
import { hasEstimate, type ConstructorPaceEntry } from './transform'
import { MIN_RANGE_RACES, TIE_S, paceTakeaway } from './fanTakeaway'

interface Props {
  entries: ConstructorPaceEntry[]
  mode: PaceMode
  season: number
  /** The race's circuit name, or null for the season average. */
  raceLabel: string | null
}

export default function PaceFanView({ entries, mode, season, raceLabel }: Props) {
  const isSeason = raceLabel === null
  const where = raceLabel ?? `the ${season} season`
  const t = paceTakeaway(entries, { mode, season: isSeason, where })
  const rows = rankBy(entries.filter(hasEstimate), (e) => e.pace_s, 'lower')
  const missing = entries.filter((e) => !isNum(e.pace_s)).map((e) => teamName(e.constructor))
  const fastest = rows[0]
  const slowest = rows[rows.length - 1]
  const modeWord = mode === 'qualifying' ? 'qualifying' : 'race'

  const items: BarItem[] = rows.map((r) => {
    const gap = r.pace_s - fastest.pace_s
    return {
      id: r.constructor,
      label: teamName(r.constructor),
      sublabel: isSeason ? plural(r.races, 'race') : `${plural(r.observations, 'lap')} used`,
      value: gap,
      valueLabel: gap <= TIE_S ? 'fastest' : `+${fmtSeconds(gap)}`,
      color: constructorColor(r.constructor),
      dim: isSeason && r.races < MIN_RANGE_RACES,
      dimReason: 'too few for a range',
    }
  })

  return (
    <div className="flex flex-col gap-6">
      <Takeaway
        headline={t.headline}
        detail={t.detail}
        estimate
        thin={t.thin}
        stats={
          rows.length > 1
            ? [
                { label: 'Teams compared', value: rows.length, hint: `on estimated ${modeWord} pace` },
                { label: 'First to last', value: fmtSeconds(slowest.pace_s - fastest.pace_s), hint: 'estimated gap a lap, fastest to slowest' },
              ]
            : undefined
        }
      />
      {rows.length > 0 && (
        <FanSection
          title={isSeason ? `How far off the fastest car, ${season}` : `How far off the fastest car at ${raceLabel}`}
          subtitle={`Estimated ${modeWord} pace: seconds a lap behind the best estimate. Shorter bar = faster car.`}
        >
          <RankedBars items={items} label="Teams ordered by estimated gap to the fastest car" scale="zero" />
          {missing.length > 0 && (
            <p className="mt-3 text-[13px] text-muted">No estimate for {joinNames(missing)}: too few usable laps.</p>
          )}
        </FanSection>
      )}
      <InfoDisclosure label="About these numbers">
        <div className="flex flex-col gap-2">
          <p>
            A statistical model splits lap time between the car and everything else: the driver, tyre state, fuel and
            conditions. The car's share is an estimate, and it cannot be separated perfectly from the people driving it.
          </p>
          <p>
            {isSeason
              ? 'The season figure is the plain average of the races that have an estimate. The likely range reflects how much the car moves from race to race.'
              : 'This is a single race. A team with fewer clean laps has a wider likely range.'}{' '}
            {mode === 'qualifying'
              ? 'Qualifying rests on only a few laps per team at each race, so treat single-race figures as rough.'
              : 'A team with fewer than 10 usable laps in a race has no estimate for it.'}
          </p>
          <p>When the top teams' likely ranges overlap, the data cannot say which car was quicker.</p>
        </div>
      </InfoDisclosure>
    </div>
  )
}
