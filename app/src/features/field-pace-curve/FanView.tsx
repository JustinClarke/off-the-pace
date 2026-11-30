// Fan view of the Field Pace Curve: the answer, one line for the field (lower is faster), then the caveats.
import { LineWithCIRibbon } from '../../ui/charts'
import { FanEmpty, FanError, FanLoading, FanSection, InfoDisclosure, Takeaway, isNum } from '../../ui/fan'
import { useQuery } from '../../data/hooks/useQuery'
import './fanQueries'
import { fieldPaceTakeaway, fmtLapTime, greenLaps, paceChart, type FanPaceRow } from './fanTakeaway'

export default function FieldPaceFanView({ season, raceId }: { season: number; raceId: string }) {
  const { data, isLoading, error } = useQuery<FanPaceRow[]>('field-pace.fan', { season, raceId })
  if (error) return <FanError error={error} />
  if (isLoading || !data) return <FanLoading />
  if (!data.length) return <FanEmpty hint="Try another race." />
  return <FieldPaceFanBody rows={data} />
}

function FieldPaceFanBody({ rows }: { rows: FanPaceRow[] }) {
  const t = fieldPaceTakeaway(rows)
  const green = greenLaps(rows)
  const { points, quickest } = paceChart(rows)
  const first = green[0]
  const last = green.length > 1 ? green[green.length - 1] : undefined

  return (
    <div className="flex flex-col gap-6">
      <Takeaway
        headline={t.headline}
        detail={t.detail}
        estimate
        thin={t.thin}
        stats={first && last && quickest ? [
          { label: `Lap ${first.lap}`, value: fmtLapTime(first.s), hint: 'first green-flag lap compared' },
          { label: `Lap ${last.lap}`, value: fmtLapTime(last.s), hint: 'last green-flag lap compared' },
          { label: 'Quickest', value: fmtLapTime(quickest.s), hint: `on lap ${quickest.lap}` },
        ] : undefined}
      />
      {quickest && (
        <FanSection
          title="How quick the field was on each lap"
          subtitle="Seconds slower than the field's quickest lap, so lower is faster. Gaps are safety car laps or laps with too few times."
        >
          <LineWithCIRibbon
            data={points}
            xLabel="lap"
            seriesLabel="Field pace"
            color="#3b82f6"
            yFormatter={(v) => (isNum(v) ? `+${Number(v.toFixed(1))}s` : '')}
            renderTooltip={(p) => (
              <div className="rounded-lg border border-border bg-surface px-3 py-2 text-[13px] shadow-xl">
                <p className="font-semibold text-[rgb(var(--color-text))]">Lap {p.x}</p>
                <p className="text-muted">
                  {isNum(p.y) ? `${fmtLapTime(quickest.s + p.y)}, ${p.y < 0.005 ? 'the quickest lap' : `${p.y.toFixed(2)}s off the quickest`}` : 'Not shown'}
                </p>
              </div>
            )}
            height={300}
          />
        </FanSection>
      )}
      <InfoDisclosure label="About these numbers">
        <div className="flex flex-col gap-2">
          <p>
            For each lap, the cars' lap times are adjusted for fuel weight and tyre type, the fastest and slowest tenth are
            dropped, and the rest are averaged. These adjusted times are estimates, not stopwatch times, so a faster line
            is not simply the cars getting lighter.
          </p>
          <p>
            The line is smoothed over five neighbouring laps, never across a safety car, virtual safety car or red flag.
            Those laps are left off the chart. The first few laps after a safety car or red flag stand on their own; they
            are drawn but not used in the first and last lap comparison.
          </p>
          <p>
            Laps with fewer than five usable lap times have no value. The comparison rests on two single points of the
            line, so one unusual lap can move it.
          </p>
        </div>
      </InfoDisclosure>
    </div>
  )
}
