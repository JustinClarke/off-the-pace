// Fan view of "Did the model call it?": how often it was right, one dot per lap, then the other two questions it
// answers, then the caveats. Replaces the confusion matrix and coverage strip with plain figures.
import { useMemo } from 'react'
import Scatter from '../../ui/charts/Scatter'
import {
  FanSection, InfoDisclosure, StatTiles, Takeaway, fmtCount, fmtPct, fmtSignedSeconds, plural, useDriverNames, type Stat,
} from '../../ui/fan'
import { COMPOUND_COLORS } from './transform'
import type { ScoreboardResult, ScatterPoint } from './transform'
import { WINDOW_LABELS, blindTakeaway, circuitLabel, cliffCalls, compoundLabel, rangeSentence } from './fanTakeaway'

// The Engineer palette draws Hard tyres near-white, which disappears on the light theme.
const FAN_COLORS: Record<string, string> = { ...COMPOUND_COLORS, HARD: '#94a3b8' }
const FALLBACK_COLOR = '#a78bfa'

export interface BlindFanViewProps {
  result: ScoreboardResult
  season: number
  inSample: boolean
  /** The model file lists no training seasons, so in-sample status is inferred from the year. */
  seasonsInferred: boolean
  compound: string | null
  circuit: string | null
}

export default function BlindTestFanView({ result, season, inSample, seasonsInferred, compound, circuit }: BlindFanViewProps) {
  const names = useDriverNames()
  const calls = cliffCalls(result.confusion)
  const scope = [compound ? `${compoundLabel(compound)} tyres` : null, circuit ? circuitLabel(circuit) : null].filter(Boolean).join(', ')
  const t = blindTakeaway(calls, { season, inSample, scope: scope || null })
  const grandsPrix = new Set(result.scatter.map((p) => p.circuitKey)).size
  const { uncensored, censored } = result.stintLife

  const stats: Stat[] = [
    {
      label: 'Right cliff window',
      value: calls.share === null ? '–' : fmtPct(calls.share),
      hint: calls.guess ? `the same answer every time: ${fmtPct(calls.guess.share)}` : 'nothing to score',
    },
    {
      label: 'Typical miss (laps)',
      value: uncensored.medianAbsErrorLaps === null ? '–' : uncensored.medianAbsErrorLaps.toFixed(1),
      hint: uncensored.medianAbsErrorLaps === null ? 'no tyre changes to check' : 'on laps left before a tyre change',
    },
    {
      label: 'Laps checked',
      value: fmtCount(calls.total),
      hint: `${plural(grandsPrix, 'Grand Prix', 'Grands Prix')}, ${season}`,
    },
  ]

  const lifeStats: Stat[] = []
  if (uncensored.n > 0) {
    lifeStats.push({
      label: 'Tyre change seen',
      value: fmtPct(uncensored.bandConsistentShare),
      hint: `of ${plural(uncensored.n, 'lap')}: the real figure was inside the likely range`,
    })
  }
  if (censored.n > 0) {
    lifeStats.push({
      label: 'Race ended first',
      value: fmtPct(censored.bandConsistentShare),
      hint: `of ${plural(censored.n, 'lap')}: the range reached at least as far as the tyre got`,
    })
  }

  const dots = useMemo(
    () => result.scatter.map((p) => {
      const base = FAN_COLORS[p.compound] ?? FALLBACK_COLOR
      return { ...p, label: `${p.driverId} lap ${p.lapInStint}`, color: p.isInEnvelope ? base : `${base}55` }
    }),
    [result.scatter],
  )
  const range = rangeSentence(result.coverageStat)
  const secs = (v: number) => (v === 0 ? '0s' : `${fmtSignedSeconds(v, 0)}`)

  return (
    <div className="flex flex-col gap-6">
      <Takeaway
        headline={t.headline}
        detail={t.detail}
        estimate={inSample ? 'Not a blind test' : 'Blind test'}
        thin={t.thin}
        stats={stats}
      />

      {calls.total > 0 && (
        <FanSection
          title="Did it see each kind of cliff coming?"
          subtitle="For each thing that really happened, the share of laps where the model said the same. Higher is better."
        >
          <StatTiles
            stats={calls.windows.map((w) => ({
              label: WINDOW_LABELS[w.cls],
              value: w.share === null ? '–' : fmtPct(w.share),
              hint: w.total === 0 ? 'never happened here' : `called on ${fmtCount(w.right)} of ${plural(w.total, 'lap')}`,
            }))}
          />
        </FanSection>
      )}

      <FanSection
        title="Predicted against what really happened"
        subtitle="One dot per lap: the extra time the tyre cost over the next five laps. Across is what happened, up is what the model said. Above zero means slower. A perfect call has the same number on both. Faded dots missed the likely range."
      >
        <Scatter
          data={dots}
          xLabel="What happened"
          yLabel="Model said"
          xFormatter={secs}
          yFormatter={secs}
          xRef={0}
          yRef={0}
          refLabel="0"
          height={360}
          legend={result.compoundFilter.map((c) => ({ label: compoundLabel(c), color: FAN_COLORS[c] ?? FALLBACK_COLOR }))}
          renderTooltip={(raw) => {
            const p = raw as unknown as ScatterPoint
            return (
              <div className="min-w-[180px] rounded-lg border border-border bg-[rgb(var(--color-bg))] px-3 py-2 text-[12px] shadow-xl">
                <p className="font-semibold text-[rgb(var(--color-text))]">{names.full(p.driverId)}</p>
                <p className="text-muted">{circuitLabel(p.circuitKey)} · {compoundLabel(p.compound)}, lap {p.lapInStint} of the stint</p>
                <p className="mt-1 text-muted">What happened: {fmtSignedSeconds(p.x)}</p>
                <p className="text-muted">Model said: {fmtSignedSeconds(p.y)}</p>
                <p className="text-muted">Likely range: {fmtSignedSeconds(p.p10)} to {fmtSignedSeconds(p.p90)}</p>
                <p className="mt-1 text-muted">{p.isInEnvelope ? 'Inside the likely range' : 'Outside the likely range'}</p>
              </div>
            )
          }}
        />
        {range && <p className="mt-3 text-[15px] leading-relaxed text-muted">{range}</p>}
      </FanSection>

      {lifeStats.length > 0 && (
        <FanSection
          title="Did it know how long the stint would last?"
          subtitle="The model also guesses how many laps are left. The two kinds of stint are scored separately."
        >
          <StatTiles stats={lifeStats} />
        </FanSection>
      )}

      <InfoDisclosure label="About these numbers">
        <div className="flex flex-col gap-2">
          <p>
            A tyre “cliff” is the point where the tyre suddenly loses pace. On each lap the model picks one of four
            windows: within 2 laps, 3 to 5 laps away, 6 or more laps away, or no cliff in the rest of the stint. The
            score is counted lap by lap, not stint by stint, and laps from the same stint tend to rise and fall together.
          </p>
          <p>
            Cliffs that are some way off, or never come, are far more common than close ones, so a high overall score can
            hide missed cliffs. That is why each window is shown on its own.
          </p>
          <p>
            “Typical miss” means half the guesses for laps left were closer than this. It only counts stints where we saw
            the tyre change. When the race ended first (or the car retired) we never learn how long the tyre would have
            lasted, so no miss is reported for those laps.
          </p>
          <p>
            Only laps where the outcome could be measured are scored, and the dot chart needs five more laps in the same
            stint, so it has fewer laps. The likely range is built to catch about 8 laps in 10.
          </p>
          <p>
            Everything here is a model estimate checked against race data.{' '}
            {inSample
              ? `The model learned from ${season}, so these figures flatter it. 2026 is the season set aside for the blind test, scored as its races are added.`
              : `The model never saw ${season} while it was learning.`}
            {seasonsInferred && ' The model file does not list the seasons it learned from, so seasons before 2026 are treated as seen.'}
          </p>
        </div>
      </InfoDisclosure>
    </div>
  )
}
