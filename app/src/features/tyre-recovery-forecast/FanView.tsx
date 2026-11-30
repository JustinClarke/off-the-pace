// Fan view of the recovery page: the answer, then one bar per tyre for how often pace picked back up, then the caveats.
import { FanSection, InfoDisclosure, RankedBars, Takeaway, fmtCount, rankBy, type BarItem } from '../../ui/fan'
import { compoundName, fanCompoundColor } from '../tyre-cliff-survival/fanCompounds'
import { pctRange, unjudged } from './transform'
import type { RecoveryRow } from './queries'
import { MIN_LAPS, isRated, recoveryTakeaway, wholePct } from './fanTakeaway'

export default function RecoveryFanView({ rows }: { rows: RecoveryRow[] }) {
  const t = recoveryTakeaway(rows)

  const missed = unjudged(rows)
  const items: BarItem[] = rankBy(rows.filter(isRated), (r) => r.recovery_rate_pct, 'higher').map((r) => ({
    id: r.compound,
    label: compoundName(r.compound),
    sublabel: `from ${fmtCount(r.judged_laps)} laps`,
    value: r.recovery_rate_pct,
    valueLabel: `${wholePct(r)}%`,
    color: fanCompoundColor(r.compound),
    unranked: r.judged_laps < MIN_LAPS,
  }))

  return (
    <div className="flex flex-col gap-6">
      <Takeaway headline={t.headline} detail={t.detail || undefined} thin={t.thin} estimate="Estimate from past stints" />
      <FanSection
        title="How often the pace came back, by tyre"
        subtitle="Share of worn-tyre laps followed by a quicker lap or two, compared with the field. Longer bar = more often."
      >
        <RankedBars
          items={items}
          label="Tyres ranked by how often pace picked back up"
          showRank={false}
          unrankedTitle={`Too few laps to rank (fewer than ${fmtCount(MIN_LAPS)})`}
        />
      </FanSection>
      <InfoDisclosure label="About these numbers">
        <p>
          A worn-tyre lap is one run after the tyre is estimated to have started losing grip sharply. It counts as a pick-up
          when the next lap or two (on average) were quicker than that lap, compared with the rest of the field, by any amount. Laps with
          nothing to compare against, mostly the last lap on a set of tyres, are left out ({fmtCount(missed.laps)} of{' '}
          {fmtCount(missed.of)}). So the figures describe laps where the driver stayed out, not the moment of a tyre change.
        </p>
        <p className="mt-2">
          Ordinary lap-to-lap variation alone would make about half of comparable laps look quicker, so a figure near half is
          no sign that a worn tyre really came back, and small gaps between tyres mean little. It says nothing about how much
          time was gained.
        </p>
        <p className="mt-2">
          All seasons together, dry tyres only, including older tyre names. The full method also has a second score from a
          fixed formula ({pctRange(rows, 'avg_recovery_prob_pct')} by tyre), based on how hard the tyre was recently pushed.
          It is not fitted to results and can order the tyres differently. These are odds from past stints, not a forecast for
          any one driver or race.
        </p>
      </InfoDisclosure>
    </div>
  )
}
