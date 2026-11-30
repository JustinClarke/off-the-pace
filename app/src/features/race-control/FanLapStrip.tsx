// Fan lap strip: one race from lap 1 to the flag with caution laps coloured on it (the virtual safety car is also
// striped, so it differs from the safety car without relying on colour), followed by each period in words.
import { plural } from '../../ui/fan'
import { KIND_COLOR, type CautionKind, type TimelineResult } from './transform'
import { FAN_KIND } from './fanTakeaway'

const KINDS: CautionKind[] = ['safety_car', 'vsc', 'red_flag']

function fill(kind: CautionKind): React.CSSProperties {
  if (kind !== 'vsc') return { backgroundColor: KIND_COLOR[kind] }
  return { backgroundImage: `repeating-linear-gradient(135deg, ${KIND_COLOR.vsc} 0 3px, rgb(113,63,18) 3px 5px)` }
}

export default function FanLapStrip({ result }: { result: TimelineResult }) {
  const { raceLaps, segments, cautionLaps } = result
  if (!raceLaps) return null
  const left = (lap: number) => ((lap - 1) / raceLaps) * 100
  const ticks: number[] = []
  for (let l = 10; l <= raceLaps - 5; l += 10) ticks.push(l)

  return (
    <div>
      <div
        role="img"
        aria-label={`${cautionLaps} of ${raceLaps} laps under caution. ${segments.length ? 'Each period is listed below.' : 'The race ran green.'}`}
        className="relative h-12 w-full overflow-hidden rounded-lg border border-border bg-emerald-500/20"
      >
        {segments.map((s) => (
          <div
            key={`${s.kind}-${s.startLap}`}
            className="absolute inset-y-0 min-w-[3px]"
            style={{ left: `${left(s.startLap)}%`, width: `${(s.laps / raceLaps) * 100}%`, ...fill(s.kind) }}
          />
        ))}
      </div>
      <div aria-hidden className="relative mt-1 h-5 text-[12px] tabular-nums text-muted">
        <span className="absolute left-0">Lap 1</span>
        {ticks.map((t) => (
          <span key={t} className={`absolute -translate-x-1/2 ${t === 10 ? 'hidden sm:inline' : ''}`} style={{ left: `${left(t)}%` }}>{t}</span>
        ))}
        <span className="absolute right-0">{raceLaps}</span>
      </div>
      <ul aria-label="Colour key" className="mt-3 flex flex-wrap gap-x-5 gap-y-2 text-[13px] text-muted">
        <li className="flex items-center gap-1.5">
          <span aria-hidden className="h-3.5 w-3.5 rounded-sm bg-emerald-500/40" />
          Green (normal racing)
        </li>
        {KINDS.map((k) => (
          <li key={k} className="flex items-center gap-1.5">
            <span aria-hidden className="h-3.5 w-3.5 rounded-sm" style={fill(k)} />
            {FAN_KIND[k].title}
          </li>
        ))}
      </ul>
      {segments.length > 0 && (
        <ol aria-label="Caution periods in order" className="mt-4 grid gap-2 sm:grid-cols-2">
          {segments.map((s) => (
            <li key={`${s.kind}-${s.startLap}`} className="flex items-center gap-3 rounded-xl border border-border px-3 py-2.5">
              <span aria-hidden className="h-8 w-2 shrink-0 rounded-full" style={fill(s.kind)} />
              <span className="min-w-0 flex-1">
                <span className="block text-[14px] font-medium text-[rgb(var(--color-text))]">{FAN_KIND[s.kind].title}</span>
                <span className="block text-[12px] text-muted">{s.laps > 1 ? `Laps ${s.startLap} to ${s.endLap}` : `Lap ${s.startLap}`}</span>
              </span>
              <span className="whitespace-nowrap text-[13px] font-semibold tabular-nums">{plural(s.laps, 'lap')}</span>
            </li>
          ))}
        </ol>
      )}
    </div>
  )
}
