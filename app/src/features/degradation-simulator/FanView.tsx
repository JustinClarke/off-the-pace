// Fan view of the simulator: a live "when is the cliff" answer, the same controls with bigger touch targets, one
// chart of the stint, the second model's cliff odds, and how the estimate works.
import { useState, type ReactNode } from 'react'
import { ChoiceChips, FanSection, InfoDisclosure, RankedBars, Takeaway, fmtPct, fmtSignedSeconds, type Stat } from '../../ui/fan'
import type { SimulatorResult } from './transform'
import FanStintChart, { type StintPoint } from './FanStintChart'
import { CLIFF_ODDS_LABELS, lapsToCliff, simulatorTakeaway, type ModelStatus } from './fanTakeaway'

// Bigger type and 40px targets for the shared control panel, applied only inside this Fan wrapper.
const CONTROL_SIZES = [
  '[&_label]:text-[13px]', '[&_span]:text-[12px]', '[&_p]:text-[12px]', '[&_h2]:text-[13px]',
  '[&_button]:min-h-[40px]', '[&_button]:text-[14px]', '[&_summary]:min-h-[40px]', '[&_summary]:text-[14px]',
  '[&_input[type=range]]:h-8', '[&_input[type=checkbox]]:h-5', '[&_input[type=checkbox]]:w-5',
  '[&_details_label]:min-h-[28px]',
].join(' ')

type Series = 'time' | 'tyre'

export interface SimulatorFanViewProps {
  result: SimulatorResult
  status: ModelStatus
  /** The shared SimulatorControls element. */
  controls: ReactNode
  compound: string
  /** Chosen circuit name; null for the generic circuit. */
  circuitName: string | null
  onCurrentLapChange: (lap: number) => void
}

export default function SimulatorFanView({ result, status, controls, compound, circuitName, onCurrentLapChange }: SimulatorFanViewProps) {
  const [series, setSeries] = useState<Series>('time')
  const t = simulatorTakeaway(result, status)
  const curve = result.laptimeCurve
  const point = curve[result.currentLap - 1]
  // Real lap times need past races for this track and tyre; without them the curve starts from zero.
  const hasHistory = result.historyBand.length > 0
  const shown: Series = hasHistory ? series : 'tyre'
  const toGo = lapsToCliff(result)
  const onset = result.cliffOnsetLap
  const cliffLap = onset > 0 && onset <= curve.length ? Math.round(onset) : null

  const stats: Stat[] = []
  if (point) {
    if (toGo !== null) {
      stats.push({ label: 'Laps to the cliff', value: toGo > 0 ? toGo : toGo === 0 ? 'Now' : 'Past', hint: `from lap ${result.currentLap}` })
    }
    stats.push({ label: 'Tyre cost', value: fmtSignedSeconds(point.tyre), hint: `a lap against a fresh tyre, lap ${result.currentLap}` })
    stats.push({
      label: 'Lap time',
      value: hasHistory ? `${point.net.toFixed(1)}s` : '–',
      hint: hasHistory ? `estimate for lap ${result.currentLap}` : 'needs a track with past data',
    })
  }

  const data: StintPoint[] = curve.map((p) => {
    const offset = shown === 'time' ? 0 : p.ref + p.fuel
    return {
      lap: p.x,
      value: p.net - offset,
      ...(hasHistory ? { range: [p.p10 - offset, p.p90 - offset] as [number, number] } : {}),
    }
  })
  const where = circuitName ? ` at ${circuitName}` : ''

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-[340px_minmax(0,1fr)] lg:grid-rows-[auto_1fr] lg:items-start">
      <div aria-live="polite" className="min-w-0 lg:col-start-2 lg:row-start-1">
        <Takeaway
          eyebrow="Your stint"
          headline={t.headline}
          detail={t.detail}
          estimate
          stats={stats}
        />
      </div>

      <div data-testid="fan-sim-controls" className={`min-w-0 lg:sticky lg:top-4 lg:col-start-1 lg:row-span-2 lg:row-start-1 ${CONTROL_SIZES}`}>
        {controls}
      </div>

      <div className="flex min-w-0 flex-col gap-6 lg:col-start-2 lg:row-start-2">
        {curve.length > 0 && (
          <FanSection
            title="Your stint, lap by lap"
            subtitle={
              <>
                {compound[0] + compound.slice(1).toLowerCase()} tyres{where}. {shown === 'time' ? 'Lower line = faster lap. Burning fuel pulls it down, tyre wear pushes it up.' : 'Higher line = more time lost to tyre wear.'}
                {cliffLap !== null && ' The red line marks the cliff estimate.'}
                {' '}The grey dashed line is the lap you are on.
                {hasHistory && ' Shading shows the spread from past stints; past the cliff it is projected, not observed.'}
              </>
            }
          >
            {hasHistory ? (
              <div className="mb-3">
                <ChoiceChips<Series>
                  label="Show"
                  value={series}
                  options={[{ value: 'time', label: 'Lap time' }, { value: 'tyre', label: 'Tyre time lost' }]}
                  onChange={setSeries}
                />
              </div>
            ) : (
              <p className="mb-3 text-[13px] text-muted">
                No past lap times for this choice, so only a rough tyre wear estimate is shown. Pick a track in the settings.
              </p>
            )}
            <FanStintChart
              data={data}
              label={shown === 'time' ? 'Lap time' : 'Tyre time lost'}
              format={(v) => (shown === 'time' ? `${v.toFixed(1)}s` : fmtSignedSeconds(v))}
              cliffLap={cliffLap}
              currentLap={result.currentLap}
            />
            {result.stintLength > 1 && (
              <label className="mt-3 flex flex-col gap-1">
                <span className="flex justify-between text-[13px] font-medium text-muted">
                  <span>Lap you are on</span>
                  <span className="tabular-nums text-[rgb(var(--color-text))]">{result.currentLap} of {result.stintLength}</span>
                </span>
                <input
                  type="range"
                  min={1}
                  max={result.stintLength}
                  step={1}
                  value={result.currentLap}
                  onChange={(e) => onCurrentLapChange(Number(e.target.value))}
                  aria-label="Lap you are on"
                  className="h-10 w-full cursor-pointer accent-[rgb(var(--color-accent))]"
                />
              </label>
            )}
          </FanSection>
        )}

        <FanSection
          title={`How close is a cliff on lap ${result.currentLap}?`}
          subtitle="The second prediction model's odds for each answer. It works separately from the red line, so the two can disagree."
        >
          {status === 'ready' ? (
            <RankedBars
              label="Cliff odds at this lap"
              showRank={false}
              items={result.cliffBars.map((b) => ({
                id: b.rawLabel,
                label: CLIFF_ODDS_LABELS[b.rawLabel] ?? b.label,
                value: b.prob,
                valueLabel: fmtPct(b.prob),
                tone: 'estimate' as const,
              }))}
            />
          ) : (
            <p role="status" className="text-[15px] text-muted">
              {status === 'loading'
                ? 'The prediction model is loading in your browser…'
                : 'The prediction model is not available right now. The stint estimate above still works.'}
            </p>
          )}
        </FanSection>

        <InfoDisclosure label="How this estimate works">
          <div className="flex flex-col gap-2">
            <p>
              The line starts from the typical pace on fresh tyres at this track in past races (2018 to 2025, split by rule
              era), adds the weight of the fuel, then adds tyre wear seen on that compound. Your team, air and rain choices
              shift the lap time. Running close behind another car and extra heat wear the tyre faster and bring the cliff
              earlier.
            </p>
            <p>
              Past data goes flat late in a stint because tyres that hit the cliff are usually swapped, so they vanish from
              the record. The extra rise after the cliff is therefore a deliberate projection from fitted tyre figures, not
              something observed. The cliff lap is a single estimate with no range of its own.
            </p>
            <p>
              The cliff odds and the laps left come from separate prediction models trained on race laps. The laps-left
              figure is about when the stint ends, not a guarantee the tyre survives that long. It is never allowed to run
              past the chequered flag, worked out from the fuel load. No chance of reaching the flag is shown, because that
              figure failed its accuracy check.
            </p>
            <p>
              Once you change a setting the stint is imaginary: some car sensor inputs the models normally see are left
              blank. A real stint you load is scored on its own recorded data until you change something. The Engineer view
              has the extra prediction chart.
            </p>
          </div>
        </InfoDisclosure>
      </div>
    </div>
  )
}
