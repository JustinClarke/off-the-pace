// Fan view of Race Control: the race's record first, then how often cautions happen across all seasons, then the
// track figure, which is an estimate shown as background and never as a forecast.
import { FanSection, InfoDisclosure, Pill, RankedBars, StatTiles, Takeaway, fmtPct, plural, type BarItem } from '../../ui/fan'
import type { HazardContext, PooledSummary, TimelineResult } from './transform'
import FanLapStrip from './FanLapStrip'
import { ownHistoryNote, raceControlTakeaway, venueNote } from './fanTakeaway'

interface Props {
  result: TimelineResult
  raceLabel: string
  season: number
  pooled: PooledSummary | null
  hazard: HazardContext
}

export default function RaceControlFanView({ result, raceLabel, season, pooled, hazard }: Props) {
  const t = raceControlTakeaway(result)
  const venue = venueNote(hazard, season)

  return (
    <div className="flex flex-col gap-6">
      <Takeaway headline={t.headline} detail={t.detail} />
      <FanSection title={`${raceLabel}, lap by lap`} subtitle="The race from start (left) to finish (right). Coloured blocks are laps run under caution.">
        <FanLapStrip result={result} />
      </FanSection>
      {pooled && <PooledSection pooled={pooled} />}
      {venue && (
        <FanSection
          title="At this track"
          subtitle={`Using only seasons before ${season}.`}
          action={venue.measured ? <Pill tone="estimate">Estimate</Pill> : undefined}
        >
          <p className="text-[15px] font-semibold leading-relaxed text-[rgb(var(--color-text))]">{venue.headline}</p>
          <p className="mt-1 text-[15px] leading-relaxed text-muted">{venue.detail}</p>
          {venue.measured && hazard.row && (
            <InfoDisclosure label="How the track figure is worked out" className="mt-4">
              <div className="flex flex-col gap-2">
                <p>
                  It counts how often a caution started in earlier races at this track:{' '}
                  {plural(hazard.row.prior_races_n, 'race')} and {plural(hazard.row.prior_racing_laps, 'racing lap')}.
                  So few races say little on their own, so the figure is pulled toward the average of all tracks.
                </p>
                <p>{ownHistoryNote(hazard)}</p>
                <p>
                  The unadjusted figure for a single track swings widely by chance, so it is not shown anywhere in this app.
                  Read this as background, not as a forecast for this weekend.
                </p>
              </div>
            </InfoDisclosure>
          )}
        </FanSection>
      )}
      <InfoDisclosure label="About these numbers">
        <div className="flex flex-col gap-2">
          <p>
            The lap record comes from the official track status feed. A lap counts as under caution if any car's lap carried
            that status, so a safety car sent out in the middle of a lap marks that lap.
          </p>
          <p>
            Caution laps of one type that run back to back are shown as one period, so two deployments with no green lap
            between them look like one. The counts can be lower than the number of times race control sent the car out.
          </p>
        </div>
      </InfoDisclosure>
    </div>
  )
}

function PooledSection({ pooled }: { pooled: PooledSummary }) {
  const seasons = pooled.perSeason.map((s) => s.season)
  const from = Math.min(...seasons)
  const to = Math.max(...seasons)
  const span = seasons.length ? `${from} to ${to}` : 'all seasons'
  const rates = [
    { label: 'Safety car', r: pooled.safetyCar },
    { label: 'Virtual safety car', r: pooled.vsc },
    { label: 'Red flag', r: pooled.redFlag },
    { label: 'Any caution', r: pooled.anyCaution },
  ]
  const items: BarItem[] = pooled.perSeason.map((s) => ({
    id: String(s.season),
    label: String(s.season),
    sublabel: `${fmtPct(s.rate)} of races`,
    value: s.rate,
    valueLabel: `${s.withCaution} of ${s.races} races`,
    tone: 'warn',
  }))

  return (
    <>
      <FanSection
        title="How often does this happen?"
        subtitle={`Share of all ${plural(pooled.races, 'race')}, ${span}, with at least one. All tracks together.`}
      >
        <StatTiles
          stats={rates.map(({ label, r }) => ({
            label,
            value: fmtPct(r.rate),
            hint: `of races since ${from}: ${r.n} of ${pooled.races}`,
          }))}
        />
        <p className="mt-3 text-[14px] text-muted">
          {fmtPct(pooled.cautionLapShare)} of all race laps, {span}, were run under a caution.
        </p>
        <InfoDisclosure label="How sure are these, and why no figure per track?" className="mt-4">
          <div className="flex flex-col gap-2">
            <p>With this many races, each share is only known roughly. The likely ranges are:</p>
            <ul className="list-disc pl-5">
              {rates.map(({ label, r }) => (
                <li key={label}>{label}: {fmtPct(r.rate)}, likely between {fmtPct(r.lo)} and {fmtPct(r.hi)}</li>
              ))}
            </ul>
            <p>
              All tracks are combined on purpose. Each track has held only a handful of these races, and the differences
              between tracks cannot be told apart from luck. A percentage for one track would look precise and mean very
              little, so we do not publish one.
            </p>
          </div>
        </InfoDisclosure>
      </FanSection>
      {items.length > 0 && (
        <FanSection
          title="Races with a caution, season by season"
          subtitle="Longer bar = a bigger share of that season's races had at least one. The clearer differences are between seasons, not tracks."
        >
          <RankedBars items={items} label="Share of races with a caution, by season" showRank={false} initial={items.length} />
        </FanSection>
      )}
    </>
  )
}
