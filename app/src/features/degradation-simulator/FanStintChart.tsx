// The one Fan chart of the simulator: a single line across the stint (lap time or tyre time lost), an optional shaded
// spread, and two markers (the cliff estimate and the lap you are on). Works on both themes.
import { Area, CartesianGrid, ComposedChart, Line, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'

export interface StintPoint {
  lap: number
  value: number
  /** [low, high] spread seen in past stints; omitted when there is no history. */
  range?: [number, number]
}

export interface FanStintChartProps {
  data: StintPoint[]
  /** What the line is, e.g. "Lap time". */
  label: string
  format: (v: number) => string
  cliffLap: number | null
  currentLap: number
}

const MUTED = 'rgb(var(--color-text-muted))'
const TICK = { fontSize: 12, fill: MUTED }

export default function FanStintChart({ data, label, format, cliffLap, currentLap }: FanStintChartProps) {
  return (
    <div role="img" aria-label={`${label} across the stint${cliffLap ? `, with the cliff estimated around lap ${cliffLap}` : ''}`}>
      <ResponsiveContainer width="100%" height={320}>
        <ComposedChart data={data} margin={{ top: 24, right: 12, bottom: 20, left: 0 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="rgb(var(--color-text) / 0.08)" />
          <XAxis dataKey="lap" type="number" domain={[1, 'dataMax']} allowDecimals={false} tick={TICK}
            label={{ value: 'Lap of the stint', position: 'insideBottom', offset: -10, fontSize: 12, fill: MUTED }} />
          <YAxis domain={['auto', 'auto']} width={56} tick={TICK} tickFormatter={(v: number) => `${Number(v.toFixed(1))}s`} />
          <Tooltip
            content={({ active, payload }) => {
              if (!active || !payload?.length) return null
              const d = payload[0].payload as StintPoint
              return (
                <div className="rounded-lg border border-border bg-[rgb(var(--color-bg))] px-3 py-2 text-[12px] shadow-xl">
                  <p className="font-semibold text-[rgb(var(--color-text))]">Lap {d.lap}</p>
                  <p className="text-muted">{label}: about {format(d.value)}</p>
                  {d.range && <p className="text-muted">Spread: {format(d.range[0])} to {format(d.range[1])}</p>}
                </div>
              )
            }}
          />
          <Area type="monotone" dataKey="range" stroke="none" fill="#0ea5e9" fillOpacity={0.18} isAnimationActive={false} />
          <Line type="monotone" dataKey="value" stroke="rgb(var(--color-text))" strokeWidth={2.5} dot={false} isAnimationActive={false} />
          <ReferenceLine x={currentLap} stroke={MUTED} strokeDasharray="3 3" />
          {cliffLap !== null && (
            <ReferenceLine x={cliffLap} stroke="#e11d48" strokeWidth={2} strokeDasharray="6 3"
              label={{ value: 'cliff', position: 'top', fontSize: 12, fill: '#e11d48' }} />
          )}
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  )
}
