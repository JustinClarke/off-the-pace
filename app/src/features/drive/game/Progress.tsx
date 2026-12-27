// How far you have come on this track: best lap, best sectors, and the last few laps as a line.
import { fmtLapTime } from '../../replay/core/format'
import type { LapBook } from '../core/book'
import { medalFor, type Targets } from '../core/targets'
import { MedalTag } from './Targets'

const W = 400
const H = 84
const SHOWN = 12

export function Trend({ times }: { times: number[] }) {
  const t = times.slice(-SHOWN)
  if (t.length < 2) return null
  const lo = Math.min(...t)
  const mid = [...t].sort((a, b) => a - b)[t.length >> 1]
  // One very slow lap would flatten all the others: it stops at the top edge.
  const hi = Math.max(lo + 0.3, Math.min(Math.max(...t), mid + (mid - lo) * 2 + 0.5))
  const x = (i: number) => 10 + (i * (W - 20)) / (t.length - 1)
  const y = (v: number) => H - 12 - ((Math.min(hi, v) - lo) / (hi - lo)) * (H - 24)
  const best = t.indexOf(lo)
  return (
    <figure className="dr-trend">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Latest laps, oldest first: ${t.map(fmtLapTime).join(', ')}`}>
        <path d={`M${t.map((v, i) => `${x(i).toFixed(1)} ${y(v).toFixed(1)}`).join('L')}`} />
        {t.map((v, i) => <g key={i} data-best={i === best || undefined}><circle cx={x(i)} cy={y(v)} r={i === best ? 6 : 4} /><circle className="dr-hit" cx={x(i)} cy={y(v)} r="14"><title>{fmtLapTime(v)}</title></circle></g>)}
      </svg>
      <figcaption>Your last {t.length} counted laps. Lower is quicker.</figcaption>
    </figure>
  )
}

export function Progress({ book, small = false, targets }: { book: LapBook; small?: boolean; /** Given = the medal is named beside the best lap. */ targets?: Targets }) {
  const { log, bestS, ideal, gained } = book
  if (bestS == null) return null
  const medal = targets && medalFor(targets, bestS)
  const spare = ideal == null ? 0 : bestS - ideal
  return (
    <div className="dr-progress" data-small={small || undefined}>
      <div className="dr-best">
        <div><span className="rp-label">Your best</span>{medal && <MedalTag medal={medal} />}<b className="rp-display">{fmtLapTime(bestS)}</b></div>
        {gained >= 0.01 && <p><b>{gained.toFixed(2)}{'\u00a0'}s</b> found since your {log.fromStart ? 'first lap' : 'earlier best'}</p>}
      </div>
      {ideal != null && (
        <>
          <dl className="dr-bests">
            {log.sectors.map((s, i) => <div key={i}><dt>Sector {i + 1}</dt><dd>{s!.toFixed(3)}</dd></div>)}
          </dl>
          <p className="dr-ideal">{spare >= 0.01 ? <>Best sectors added up: <b className="rp-mono">{fmtLapTime(ideal)}</b>. You have driven every part of it.</> : 'Your best sectors all came on your best lap.'}</p>
        </>
      )}
      <Trend times={log.times} />
    </div>
  )
}
