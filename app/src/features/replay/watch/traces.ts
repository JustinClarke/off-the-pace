// Line drawing for car traces. The x axis is whatever the caller says: seconds here, metres in a lap comparison.
export interface Rect { x: number; y: number; w: number; h: number }

export interface Axis {
  from: number
  to: number
}
const xAt = (r: Rect, a: Axis, v: number) => r.x + ((v - a.from) / (a.to - a.from)) * r.w

export interface Series {
  n: number
  /** Position on the axis of point i. */
  at(i: number): number
  /** 0..1 up the rectangle, or null for no data (breaks the line). */
  value(i: number): number | null
}

export function plotLine(g: CanvasRenderingContext2D, r: Rect, a: Axis, s: Series, stroke: string, width: number, fill?: string) {
  let open = false
  let x0 = 0
  let x = 0
  const shut = () => {
    if (!open) return
    open = false
    g.strokeStyle = stroke
    g.lineWidth = width
    g.stroke()
    if (fill) {
      g.lineTo(x, r.y + r.h)
      g.lineTo(x0, r.y + r.h)
      g.closePath()
      g.fillStyle = fill
      g.fill()
    }
  }
  for (let i = 0; i < s.n; i++) {
    const v = s.value(i)
    if (v == null) {
      shut()
      continue
    }
    x = xAt(r, a, s.at(i))
    const y = r.y + r.h - v * r.h
    if (open) g.lineTo(x, y)
    else {
      open = true
      x0 = x
      g.beginPath()
      g.moveTo(x, y)
    }
  }
  shut()
}

/** Solid blocks where value is above one half: for on/off signals such as the brake. */
export function plotBlocks(g: CanvasRenderingContext2D, r: Rect, a: Axis, s: Series, fill: string) {
  g.fillStyle = fill
  let start: number | null = null
  for (let i = 0; i <= s.n; i++) {
    const on = i < s.n && (s.value(i) ?? 0) > 0.5
    if (on && start == null) start = s.at(i)
    if (!on && start != null) {
      const x = xAt(r, a, start)
      g.fillRect(x, r.y, Math.max(1.5, xAt(r, a, i < s.n ? s.at(i) : a.to) - x), r.h)
      start = null
    }
  }
}
