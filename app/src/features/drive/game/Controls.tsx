// What every button does, drawn round a pad or listed as keys. The words come from the input module's own map.
import type { InputDevice } from '../core/types'
import { BINDINGS } from '../input'

type Pos = { does: string; x: number; y: number; side: 'l' | 'r'; row: number }
/** Where each control sits on the drawing (0 0 200 130), and which label row it is tied to. */
const PLAYSTATION: Pos[] = [
  { does: 'Brake', x: 47, y: 14, side: 'l', row: 0 },
  { does: 'Change camera', x: 47, y: 24, side: 'l', row: 1 },
  { does: 'Back to the track', x: 66, y: 33, side: 'l', row: 2 },
  { does: 'Try that corner again', x: 47, y: 57, side: 'l', row: 3 },
  { does: 'Steer', x: 74, y: 76, side: 'l', row: 4 },
  { does: 'Accelerate', x: 153, y: 14, side: 'r', row: 0 },
  { does: 'Pause', x: 134, y: 33, side: 'r', row: 1 },
  { does: 'Open or close DRS', x: 153, y: 38, side: 'r', row: 2 },
  { does: 'Shift up', x: 153, y: 62, side: 'r', row: 3 },
  { does: 'Shift down', x: 141, y: 50, side: 'r', row: 4 },
  { does: 'Restart the lap', x: 100, y: 38, side: 'l', row: 5 },
]
/** An Xbox pad has its left stick where the d-pad is, and restarts from the right stick. */
const XBOX_AT: Record<string, Partial<Pos>> = { Steer: { x: 47, y: 50, row: 3 }, 'Try that corner again': { x: 74, y: 85, row: 4 }, 'Restart the lap': { x: 126, y: 76 } }
const XBOX: Pos[] = PLAYSTATION.map((p) => ({ ...p, ...XBOX_AT[p.does] }))

const ROW = 23
const rowY = (r: number) => 14 + r * ROW

export function ControlsDiagram({ device, manual }: { device: InputDevice; manual: boolean }) {
  const shown = BINDINGS.filter((b) => b.when !== 'menus' && (manual || !b.does.startsWith('Shift')))
  if (device.kind === 'keyboard') {
    return (
      <dl className="dr-keys">
        {shown.map((b) => <div key={b.does}><dt>{b.keyboard.split(/(, or | or | and )/).map((k, i) => (i % 2 ? <span key={i}>{k}</span> : <kbd key={i}>{k}</kbd>))}</dt><dd>{b.does}</dd></div>)}
      </dl>
    )
  }
  const xbox = device.family === 'xbox'
  const spots = (xbox ? XBOX : PLAYSTATION).filter((p) => shown.some((b) => b.does === p.does))
  const name = (does: string) => {
    const b = shown.find((x) => x.does === does)!
    return xbox ? b.xbox : b.playstation
  }
  return (
    <svg className="dr-pad" viewBox="-134 0 462 142" role="img" aria-label={spots.map((p) => `${name(p.does)}: ${p.does}`).join('. ')}>
      <g className="dr-pad-body">
        <path d="M37 13q10-6 22 0M141 13q12-6 22 0" />
        <path d="M34 26q14-8 30-3h72q16-5 30 3c10 12 22 60 22 78 0 16-18 20-27 5l-13-22H52l-13 22c-9 15-27 11-27-5 0-18 12-66 22-78Z" />
        {!xbox && <rect x="79" y="27" width="42" height="24" rx="4" />}
        {(xbox ? [[47, 50], [126, 76]] : [[74, 76], [126, 76]]).map(([x, y]) => <circle key={x} cx={x} cy={y} r="11" />)}
        <path d={xbox ? 'M70 66h8v8h8v8h-8v8h-8v-8h-8v-8h8z' : 'M43 38h8v8h8v8h-8v8h-8v-8h-8v-8h8z'} />
        {[[153, 38], [165, 50], [153, 62], [141, 50]].map(([x, y]) => <circle key={`${x}${y}`} cx={x} cy={y} r="5" />)}
      </g>
      {spots.map((p) => {
        const left = p.side === 'l'
        const y = rowY(p.row)
        const edge = left ? -8 : 208
        return (
          <g key={p.does}>
            <path className="dr-pad-lead" d={`M${edge} ${y}H${left ? 4 : 196}L${p.x} ${p.y}`} />
            <circle className="dr-pad-dot" cx={p.x} cy={p.y} r="2.6" />
            <text x={left ? -12 : 212} y={y - 1} textAnchor={left ? 'end' : 'start'} className="dr-pad-does">{p.does}</text>
            <text x={left ? -12 : 212} y={y + 10} textAnchor={left ? 'end' : 'start'} className="dr-pad-name">{name(p.does)}</text>
          </g>
        )
      })}
    </svg>
  )
}
