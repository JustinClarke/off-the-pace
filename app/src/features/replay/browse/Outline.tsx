// A circuit, drawn as one line. When its link is hovered or focused (or `lit`), a car runs round it leaving a trace.
import { useMemo } from 'react'
import { smooth } from './races'

/** Short mark across the line at the first point of the path: where the lap starts. */
function startMark(path: string, size: number): string | null {
  const n = path.match(/-?\d+(?:\.\d+)?/g)?.slice(0, 4).map(Number)
  if (!n || n.length < 4) return null
  const [x, y, x2, y2] = n
  const len = Math.hypot(x2 - x, y2 - y)
  if (!len) return null
  const [nx, ny] = [(-(y2 - y) / len) * size, ((x2 - x) / len) * size]
  return `M${x - nx} ${y - ny}L${x + nx} ${y + ny}`
}

/** Crop to the circuit, with room for the line, so a wide one fills a wide space. */
function frame(path: string): string {
  const n = path.match(/-?\d+(?:\.\d+)?/g)?.map(Number) ?? []
  const [xs, ys] = [n.filter((_, i) => i % 2 === 0), n.filter((_, i) => i % 2 === 1)]
  if (xs.length < 3) return '-5 -5 110 110'
  const [x, y] = [Math.min(...xs) - 5, Math.min(...ys) - 5]
  return `${x} ${y} ${Math.max(...xs) + 5 - x} ${Math.max(...ys) + 5 - y}`
}

export interface OutlineProps {
  path: string
  /** Line width in the outline's own 0-100 units. */
  weight?: number
  /** Hold the trace on. */
  lit?: boolean
}

export default function Outline({ path, weight = 2, lit = false }: OutlineProps) {
  const mark = startMark(path, weight * 1.9)
  const d = useMemo(() => smooth(path), [path])
  return (
    <svg viewBox={frame(path)} className="rp-b-outline" data-lit={lit || undefined} aria-hidden focusable="false">
      <path className="rp-b-line" d={d} strokeWidth={weight} />
      <path className="rp-b-trace" d={d} strokeWidth={weight * 1.15} pathLength={1} />
      {mark && <path className="rp-b-mark" d={mark} strokeWidth={weight * 0.7} />}
      <path className="rp-b-car" d={d} strokeWidth={weight * 2.6} pathLength={1} />
    </svg>
  )
}
