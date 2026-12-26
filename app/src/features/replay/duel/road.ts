// Paints the road by who is gaining: colour for whom, strength for how much, rungs across it for the rival.
import { mix } from '../core/format'
import type { Decorate } from '../watch/TrackMap'
import type { Comparison, ZoneGain } from './compare'
import { STEP_M } from './lap'
import { gainText } from './words'

/** Road where it is too close to call, and road not driven yet. */
export const PALE = '#66717c'
const AHEAD = '#232c36'

export const strength = (paint: number) => 0.3 + 0.7 * Math.abs(paint)

/** Who gains at s metres: above zero the first car, 0 too close to call, null not driven yet. */
export function roadGain(c: Comparison) {
  const last = c.gap.length - 1
  return (s: number): number | null => {
    if (!c.complete && s > c.reachedM) return null
    // The road is painted in 20 m pieces: take the strongest call inside the piece.
    let p = 0
    for (let k = 0; k <= 4; k++) {
      const v = c.paint[Math.min(last, Math.round(s / STEP_M) + k)]
      if (Math.abs(v) > Math.abs(p)) p = v
    }
    return p
  }
}

export function roadColor(c: Comparison, colors: [string, string]) {
  const gain = roadGain(c)
  return (s: number): string => {
    const p = gain(s)
    if (p == null) return AHEAD
    return p ? mix(PALE, colors[p > 0 ? 0 : 1], strength(p)) : PALE
  }
}

/** Runs of road won by the rival, as [from, to] metres. */
export function rivalRuns(c: Comparison): [number, number][] {
  const out: [number, number][] = []
  let from: number | null = null
  for (let i = 0; i <= c.paint.length; i++) {
    const on = i < c.paint.length && c.paint[i] < 0
    if (on && from == null) from = c.a.s[i]
    if (!on && from != null) {
      out.push([from, c.a.s[i - 1]])
      from = null
    }
  }
  return out
}

export function decorate(c: Comparison, top: ZoneGain[], codes: [string, string], colors: [string, string], zone: ZoneGain | null): Decorate {
  const runs = rivalRuns(c)
  return (g, at, road) => {
    g.lineCap = 'butt'
    g.strokeStyle = 'rgba(5,7,10,0.62)'
    g.lineWidth = road.zoomed ? 2.5 : 1.6
    const every = road.zoomed ? 9 : 5
    for (const [from, to] of runs) {
      let was = at(from)
      let left = every
      for (let s = from; s <= to; s += 1) {
        const p = at(s)
        left -= Math.hypot(p.x - was.x, p.y - was.y)
        was = p
        if (left > 0) continue
        left = every
        const a = at(s, -road.width / 2)
        const b = at(s, road.width / 2)
        g.beginPath()
        g.moveTo(a.x, a.y)
        g.lineTo(b.x, b.y)
        g.stroke()
      }
    }

    if (road.zoomed && zone) {
      // Where the corner's clock starts.
      const a = at(zone.fromM, -road.width / 2 - 6)
      const b = at(zone.fromM, road.width / 2 + 6)
      g.setLineDash([4, 4])
      g.strokeStyle = '#eef2f5'
      g.lineWidth = 2
      g.beginPath()
      g.moveTo(a.x, a.y)
      g.lineTo(b.x, b.y)
      g.stroke()
      g.setLineDash([])
      return []
    }

    // The corners in the list, named where they are.
    const boxes: [number, number, number, number][] = []
    const line: { x: number; y: number }[] = []
    for (let s = 0; s < c.a.s[c.a.s.length - 1]; s += 25) line.push(at(s))
    top.forEach((z, i) => {
      const mid = z.apexM ?? (z.fromM + z.toM) / 2
      // A small map has room for the number only; the list below it has the rest.
      const text = road.w < 460 ? `${i + 1}` : `${i + 1}  ${codes[z.winner!]} ${gainText(z.gainS)}`
      g.font = '600 13px "IBM Plex Mono", ui-monospace, monospace'
      const w = g.measureText(text).width + 16
      const h = 24
      let best: { x: number; y: number; bad: number } | null = null
      const p = at(mid)
      const reaches = road.w < 460 ? [16, 24, 36] : [20, 34, 50, 70]
      for (let k = 0; k < 16; k++) {
        const ux = Math.cos((k * Math.PI) / 8)
        const uy = Math.sin((k * Math.PI) / 8)
        for (const reach of reaches) {
          // `reach` is the clear space between the road and the nearest edge of the label.
          const x = p.x + ux * (reach + w / 2) - w / 2
          const y = p.y + uy * (reach + h / 2) - h / 2
          let bad = reach / 25
          if (x < 4 || y < 4 || x + w > road.w - 4 || y + h > road.h - 4) bad += 100
          for (const b of boxes) if (x < b[0] + b[2] + 4 && x + w + 4 > b[0] && y < b[1] + b[3] + 4 && y + h + 4 > b[1]) bad += 50
          for (const r of line) if (r.x > x - 11 && r.x < x + w + 11 && r.y > y - 11 && r.y < y + h + 11) bad += 4
          if (!best || bad < best.bad) best = { x, y, bad }
        }
      }
      if (!best || best.bad >= 100) return
      const { x, y } = best
      boxes.push([x, y, w, h])
      g.strokeStyle = 'rgba(238,242,245,0.55)'
      g.lineWidth = 1
      g.beginPath()
      g.moveTo(p.x, p.y)
      g.lineTo(Math.max(x, Math.min(x + w, p.x)), Math.max(y, Math.min(y + h, p.y)))
      g.stroke()
      g.beginPath()
      g.roundRect(x, y, w, h, 5)
      g.fillStyle = '#0a0e13'
      g.fill()
      g.strokeStyle = colors[z.winner!]
      g.lineWidth = 1.5
      g.stroke()
      g.fillStyle = colors[z.winner!]
      g.textAlign = 'left'
      g.textBaseline = 'middle'
      g.fillText(text, x + 8, y + h / 2 + 1)
    })
    return boxes
  }
}
