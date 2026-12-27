// Which corner to practise: every one with your best time there, and a small map that shows where it is.
import { useMemo, useState } from 'react'
import type { PracticeCorner } from '../core/practice'
import type { LoadedTrack } from '../core/types'
import { mod } from '../../replay/onboard/math'
import { newPathPoint, samplePath } from '../../replay/onboard/track'
import { miniMap, type MiniMap } from './map'
import { tryTime } from './words'

/** The stretch an attempt is driven on, as a line on the small map. */
export function stretchPath({ model }: LoadedTrack, map: MiniMap, c: PracticeCorner): string {
  const p = newPathPoint()
  const pts: string[] = []
  const n = Math.max(2, Math.ceil(c.length / 12))
  for (let i = 0; i <= n; i++) {
    samplePath(model, mod(c.start + (c.length * i) / n, model.length), p)
    pts.push(`${map.px(p.x, p.z).toFixed(1)} ${map.py(p.x, p.z).toFixed(1)}`)
  }
  return `M${pts.join('L')}`
}

interface Props {
  track: LoadedTrack
  corners: readonly PracticeCorner[]
  /** Best counted attempt at each, seconds, by corner id. */
  bests: ReadonlyMap<string, number>
  /** The one being practised now. */
  current?: string | null
  /** The one that cost most on the last lap. */
  most?: string | null
  disabled?: boolean
  onPick: (c: PracticeCorner) => void
  /** The corner under the focus or the mouse, for a map elsewhere on the page. */
  onLook?: (c: PracticeCorner | null) => void
}

export function Corners({ track, corners, bests, current = null, most = null, disabled, onPick, onLook }: Props) {
  const [seen, setSeen] = useState<PracticeCorner | null>(() => corners.find((c) => c.id === (current ?? most)) ?? null)
  const map = useMemo(() => miniMap(track.model, track.file.track.rotationDeg, 300, 150, 8), [track])
  const look = (c: PracticeCorner) => { setSeen(c); onLook?.(c) }
  return (
    <div className="dr-corners">
      <svg viewBox={`0 0 ${map.w} ${map.h}`} aria-hidden="true">
        <path className="dr-map-road" d={map.path} /><path className="dr-map-line" d={map.line} />
        {seen && <path className="dr-map-stretch" d={stretchPath(track, map, seen)} />}
      </svg>
      <ol>
        {corners.map((c) => {
          const best = bests.get(c.id)
          return (
            <li key={c.id}>
              <button type="button" data-nav data-corner={c.id} data-most={c.id === most || undefined} disabled={disabled} aria-current={c.id === current || undefined} onFocus={() => look(c)} onPointerEnter={() => look(c)} onClick={() => onPick(c)}>
                <span>
                  <b className="rp-display">{c.label}</b>
                  {c.id === most && <small>Most to find</small>}
                  {c.id === current && <small>Now</small>}
                </span>
                <span className="rp-mono">{best == null ? <i aria-label="No time yet">–</i> : tryTime(best)}</span>
              </button>
            </li>
          )
        })}
      </ol>
    </div>
  )
}
