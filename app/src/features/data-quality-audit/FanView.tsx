// Fan view of "Can I trust the data?": the usable share, races with the fewest usable laps first, why laps are
// left out, and any race with no data at all.
import { FanSection, InfoDisclosure, RankedBars, Takeaway, fmtCount, plural, type BarItem } from '../../ui/fan'
import type { QualityResult, UnavailableRace } from './transform'
import { LOW_USABLE_PCT, pctLabel, qualityTakeaway, seasonTotals, usableShare } from './fanTakeaway'

interface Props {
  result: QualityResult[]
  unavailable: UnavailableRace[]
  season: number
}

export default function DataQualityFanView({ result, unavailable, season }: Props) {
  const totals = seasonTotals(result)
  const t = qualityTakeaway(result, season, unavailable.length)

  const items: BarItem[] = result
    .filter((r) => usableShare(r) !== null)
    .sort((a, b) => (usableShare(a) as number) - (usableShare(b) as number) || a.round - b.round)
    .map((r) => {
      const share = usableShare(r) as number
      const low = share * 100 < LOW_USABLE_PCT
      return {
        id: r.race_id,
        label: r.circuit_name === r.race_id ? `Round ${r.round}` : r.circuit_name,
        sublabel: [
          `${fmtCount(r.usable_laps)} of ${fmtCount(r.total_laps)} laps`,
          r.rain_laps > 0 ? `${fmtCount(r.rain_laps)} wet` : '',
          low ? `under ${LOW_USABLE_PCT}%` : '',
        ].filter(Boolean).join(' · '),
        value: share,
        valueLabel: `${pctLabel(r.usable_laps, r.total_laps)} usable`,
        tone: low ? 'warn' : 'neutral',
      }
    })

  return (
    <div className="flex flex-col gap-6">
      <Takeaway
        headline={t.headline}
        detail={t.detail}
        thin={t.thin}
        stats={totals.total > 0 ? [
          { label: 'Usable laps', value: fmtCount(totals.usable), hint: 'used by the tyre and driver models' },
          { label: 'Left out', value: fmtCount(totals.total - totals.usable), hint: 'recorded but not used' },
          { label: 'Races checked', value: totals.races, hint: unavailable.length ? `plus ${unavailable.length} with no data` : `in ${season}` },
        ] : undefined}
      />

      <FanSection
        title="Which races have the fewest usable laps"
        subtitle={`Share of each race's recorded laps the models can use, lowest first. Amber marks races under ${LOW_USABLE_PCT}%.`}
      >
        <RankedBars items={items} label={`Races in ${season} ranked by share of usable laps, lowest first`} showRank={false} />
      </FanSection>

      <FanSection title="Why a lap is left out" subtitle="A lap can be left out for more than one reason.">
        <ul className="flex list-disc flex-col gap-2 pl-4 text-[15px] leading-relaxed text-muted">
          <li>Safety car, virtual safety car, red flag and restart laps: nobody is racing at normal pace.</li>
          <li>Wet laps: tyres behave differently in the rain{totals.rain > 0 ? ` (${plural(totals.rain, 'lap')} in ${season})` : ''}.</li>
          <li>The first and last lap of each run on a set of tyres, such as leaving or entering the pits{totals.outIn > 0 ? ` (${plural(totals.outIn, 'lap')})` : ''}.</li>
          <li>Laps far off the driver's recent pace, for example a mistake, damage or a sudden loss of tyre grip.</li>
          <li>Other laps the data checks mark as too disrupted to use.</li>
        </ul>
      </FanSection>

      {unavailable.length > 0 && (
        <FanSection title="Races with no data" subtitle="These are gaps in the source, not races with zero laps.">
          <ul className="flex flex-col gap-2 text-[14px] leading-relaxed text-muted">
            {unavailable.map((r) => (
              <li key={r.race_id}>
                <span className="font-medium text-[rgb(var(--color-text))]">{r.circuit_name}</span> (round {r.round}): {r.reason}
              </li>
            ))}
          </ul>
        </FanSection>
      )}

      <InfoDisclosure label="About these numbers">
        <p>
          "Usable" means a lap passed every check the models apply. Other pages apply their own filters, so their lap
          counts can differ. Races with few usable laps give shakier estimates elsewhere on this site, including the
          equal-car standings and the tyre wear views. A usable lap is not a guarantee that a model built on it is right.
        </p>
      </InfoDisclosure>
    </div>
  )
}
