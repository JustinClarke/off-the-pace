// Fan view of Track Evolution: the answer, the trend line with a worded axis, then the caveats.
import { LineWithCIRibbon } from '../../ui/charts'
import type { MaybeCIPoint } from '../../ui/charts'
import { FanSection, InfoDisclosure, Takeaway, isNum } from '../../ui/fan'
import type { TransformResult } from './transform'
import { trackTakeaway, trendEnds, vsAverage } from './fanTakeaway'

function TrendTooltip({ point }: { point: MaybeCIPoint }) {
  return (
    <div className="rounded-lg border border-border bg-surface px-3 py-2 text-[13px] shadow-xl">
      <p className="font-semibold text-[rgb(var(--color-text))]">Lap {point.x}</p>
      <p className="text-muted">Steady trend: {isNum(point.y) ? `${vsAverage(point.y)}${Math.abs(point.y) < 0.005 ? ' with' : ' than'} the race average` : 'not measured'}</p>
      {isNum(point.y2) && <p className="text-muted">Track temperature: {vsAverage(point.y2)}</p>}
    </div>
  )
}

export default function TrackEvolutionFanView({ result }: { result: TransformResult }) {
  const t = trackTakeaway(result.rubberPoints, result.hasRain)
  const ends = trendEnds(result.rubberPoints)

  return (
    <div className="flex flex-col gap-6">
      <Takeaway
        headline={t.headline}
        detail={t.detail}
        estimate
        thin={t.thin}
        stats={ends && ends.n > 1 ? [
          { label: `Lap ${ends.first.lap}`, value: vsAverage(ends.first.v), hint: 'against the race average, on the steady trend' },
          { label: `Lap ${ends.last.lap}`, value: vsAverage(ends.last.v), hint: 'against the race average, on the steady trend' },
        ] : undefined}
      />
      <FanSection
        title="How lap times shifted through the race"
        subtitle="Cars leave rubber on the racing line, which usually adds grip as laps go by. Across: lap number. Up: seconds a lap against the race average, so lower is faster."
      >
        <LineWithCIRibbon
          data={result.rubberPoints}
          seriesLabel="Steady trend"
          secondaryLabel="Track temperature effect"
          color="#10b981"
          secondaryColor="#d97706"
          yFormatter={(v) => (isNum(v) ? `${v > 0 ? '+' : ''}${v.toFixed(1)}s` : '')}
          renderTooltip={(p) => <TrendTooltip point={p} />}
          height={300}
        />
      </FanSection>
      <InfoDisclosure label="About these numbers">
        <div className="flex flex-col gap-2">
          <p>
            Both lines are estimates taken from the average lap time of the field, with fuel weight and tyre type taken out.
            They cover one race, not practice or qualifying.
          </p>
          <p>
            The steady trend is one straight line fitted to the race. It is usually read as rubber building up, but it also
            picks up anything else that changes lap times steadily. The model only lets it show a track getting faster or
            staying the same, never slower.
          </p>
          <p>
            The track temperature line is the part of what is left over that moves with track temperature. It sits at zero
            where it could not be fitted. Laps without enough lap times are left out. Wet laps are kept in, and a lap with no
            weather reading is counted as neither wet nor dry.
          </p>
        </div>
      </InfoDisclosure>
    </div>
  )
}
