// Where the map looks: the whole circuit, one stretch of it, the starting grid, or one car. Pure sums, no drawing.
import type { Engine } from '../core/engine'

export interface View { scale: number; ox: number; oy: number; cos: number; sin: number; w: number; h: number; dpr: number; /** Width of the road in pixels. */ road: number }
export interface Size { w: number; h: number; dpr: number }
export interface Stretch { from: number; to: number }
/** A car waiting for the start, and the side of the road it is drawn on. */
export interface Stand { code: string; x: number; y: number; s: number; at: number; side: -1 | 1 }

const clamp = (lo: number, v: number, hi: number) => Math.max(lo, Math.min(hi, v))
const ease = (a: number, b: number, v: number) => {
  const k = clamp(0, (v - a) / (b - a), 1)
  return k * k * (3 - 2 * k)
}

/** World metres (y up) to screen pixels (y down), turned clockwise by the circuit's rotation. */
export const sx = (v: View, x: number, y: number) => (x * v.cos + y * v.sin) * v.scale + v.ox
export const sy = (v: View, x: number, y: number) => (x * v.sin - y * v.cos) * v.scale + v.oy

const turn = (engine: Engine) => {
  const a = (engine.race.track.rotationDeg * Math.PI) / 180
  return { cos: Math.cos(a), sin: Math.sin(a) }
}

/** Fits points, flat [x, y, ...], into the box. `least` metres are always shown. */
function fitPoints(engine: Engine, pts: number[], z: Size, pad: number, road: (scale: number) => number, least = 0): View {
  const { cos, sin } = turn(engine)
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity
  for (let i = 0; i < pts.length; i += 2) {
    const x = pts[i] * cos + pts[i + 1] * sin
    const y = pts[i] * sin - pts[i + 1] * cos
    x0 = Math.min(x0, x)
    x1 = Math.max(x1, x)
    y0 = Math.min(y0, y)
    y1 = Math.max(y1, y)
  }
  const scale = Math.max(0.0001, Math.min((z.w - pad * 2) / Math.max(least, x1 - x0), (z.h - pad * 2) / Math.max(least, y1 - y0)))
  return { ...z, scale, cos, sin, ox: z.w / 2 - ((x0 + x1) / 2) * scale, oy: z.h / 2 - ((y0 + y1) / 2) * scale, road: road(scale) }
}

export function wholeView(engine: Engine, z: Size, mini: boolean, focus: Stretch | null): View {
  const { centerline: c, lengthM } = engine.race.track
  const step = lengthM / (c.length / 3)
  const pts: number[] = []
  for (let i = 0; i < c.length; i += 3) {
    const at = (i / 3) * step
    if (!focus || (at >= focus.from && at <= focus.to)) pts.push(c[i], c[i + 1])
  }
  const pad = mini ? 14 : focus ? Math.min(90, z.w * 0.16, z.h * 0.2) : Math.min(48, z.w * 0.1)
  return fitPoints(engine, pts, z, pad, () => (mini ? 4 : focus ? clamp(24, z.w / 16, 40) : clamp(8, z.w / 78, 13)))
}

/** Metres shown across the shorter side when the map stays with one car. */
const FOLLOW_M = 520
export function followView(whole: View, x: number, y: number): View {
  const scale = Math.max(whole.scale * 1.8, Math.min(whole.w, whole.h) / FOLLOW_M)
  return {
    ...whole, scale, road: clamp(whole.road, scale * 16, 22),
    ox: whole.w / 2 - (x * whole.cos + y * whole.sin) * scale,
    oy: whole.h / 2 - (x * whole.sin - y * whole.cos) * scale,
  }
}

/** From one view to another. The line between the two centres stays straight on screen while the scale changes. */
export function blend(a: View, b: View, k: number): View {
  if (k <= 0) return a
  if (k >= 1) return b
  const scale = a.scale * (b.scale / a.scale) ** k
  const f = Math.abs(b.scale / a.scale - 1) < 0.01 ? k : (scale - a.scale) / (b.scale - a.scale)
  return { ...b, scale, ox: a.ox + (b.ox - a.ox) * f, oy: a.oy + (b.oy - a.oy) * f, road: a.road + (b.road - a.road) * k }
}

/** A gap longer than this ends the group: the car is not lined up with the others. */
const GROUP_M = 60
/** A driver this far from the rest is left out, or the zoom would show nothing. */
const REACH_M = 260
/** Cars waiting for the start, front first. The data puts them all on one line, so sides alternate. That part is drawn. */
export function standsOf(engine: Engine): Stand[] {
  const L = engine.race.track.lengthM
  return engine.race.drivers
    .flatMap((d) => { const p = engine.pos(d.code, -0.5); return p ? [{ code: d.code, x: p.x, y: p.y, s: p.s, at: p.progress * L }] : [] })
    .sort((a, b) => b.at - a.at)
    .map((c, i) => ({ ...c, side: i % 2 ? 1 : -1 }))
}
/** The biggest group of waiting cars, and your own car if it is not too far from it. */
export function groupOf(stands: Stand[], me: string | null): Stand[] {
  let best: Stand[] = []
  let run: Stand[] = []
  for (const c of stands) {
    if (run.length && run[run.length - 1].at - c.at > GROUP_M) run = []
    run.push(c)
    if (run.length > best.length) best = run
  }
  const mine = stands.find((c) => c.code === me)
  if (!mine || best.includes(mine)) return best
  return best.length && Math.min(Math.abs(mine.at - best[0].at), Math.abs(mine.at - best[best.length - 1].at)) < REACH_M ? [...best, mine] : best
}
export function gridView(engine: Engine, group: Stand[], z: Size): View {
  const pad = clamp(34, Math.min(z.w, z.h) * 0.14, 84)
  return fitPoints(engine, group.flatMap((c) => [c.x, c.y]), z, pad, (scale) => clamp(28, scale * 14, 62), 60)
}

/** How much the map is about the grid: 1 while the cars wait, easing to 0 as they pull away. In race time, so scrubbing back shows it again. */
export function gridShare(t: number, calm: boolean): number {
  if (calm) return t > -12 && t < 1 ? 1 : 0
  return t < 0 ? ease(-15, -11, t) : 1 - ease(0.3, 6, t)
}
