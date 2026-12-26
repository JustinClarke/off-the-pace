// The circuit from above. One canvas for the road, one for the cars, so only the cars are redrawn each frame.
// Knows nothing about the race order: it draws the cars it is given, each at its own time if asked.
import { useEffect, useRef } from 'react'
import type { Engine } from '../core/engine'
import { hexToRgb, luminance } from '../core/format'
import type { CarSample, PosSample, ReplayClock, TrackPoint, TrackStatus } from '../core/types'
import { blend, followView, gridShare, gridView, groupOf, standsOf, sx, sy, wholeView, type Stand, type View } from './mapView'

export interface MapCar {
  code: string
  color: string
  /** 'me' is large and lit with a trail, 'near' is named first, 'field' is quiet. */
  role: 'me' | 'near' | 'field'
  dim?: boolean
  /** No name beside the dot. */
  quiet?: boolean
  /** Time to draw this car at, from the clock's t. Default: the same t. */
  timeOf?: (t: number) => number
  /** Which half of the road to draw it in, -1 left to 1 right, so two cars side by side are both seen. Default: where it is. */
  lane?: number
  /** Drawn hollow, to tell two cars apart without colour. */
  ring?: boolean
}

/** Draws on the road layer and returns the boxes it filled, which corner numbers then avoid. `at` gives screen pixels for a place on the track, `off` pixels to its right. */
export type Decorate = (g: CanvasRenderingContext2D, at: (s: number, off?: number) => { x: number; y: number }, road: { width: number; w: number; h: number; zoomed: boolean }) => [number, number, number, number][]

interface Props {
  engine: Engine
  clock: ReplayClock
  /** In label priority order. */
  cars: MapCar[]
  /** Glow colour of the road. */
  accent: string
  /** Small version: no corner numbers, no labels. */
  mini?: boolean
  /** 'pedals' colours the trail by throttle and brake. */
  trail?: 'plain' | 'pedals'
  /** Paints the road by place, e.g. who gains there. null = normal road. Keep the function stable. */
  roadColor?: (s: number) => string | null
  /** Extra marks on the road layer. Keep the function stable. */
  decorate?: Decorate
  /** Show only this stretch, in metres along the centreline. null = the whole circuit. Keep the object stable. */
  focus?: { from: number; to: number } | null
  showPitLane?: boolean
  /** Before the start, zoom in on the waiting cars and draw them in two columns. 'grid' also marks the slots. */
  lineup?: 'grid' | 'queue' | null
  /** Stay with the 'me' car. */
  follow?: boolean
  onSelect?: (code: string) => void
}

const TRAIL_S = { plain: 3.2, pedals: 9 }
const MONO = '"IBM Plex Mono", ui-monospace, monospace'
const ROAD: Record<TrackStatus, string> = { green: '#737b84', yellow: '#737b84', vsc: '#a8842f', sc: '#c08f22', red: '#b03540' }
export const COAST = '#46515c'
/** White, unless the car itself is white. */
export const brakeColor = (accent: string) => (luminance(accent) > 0.75 ? '#ffb81c' : '#ffffff')
const rgba = (hex: string, a: number) => {
  const [r, g, b] = hexToRgb(hex)
  return `rgba(${r},${g},${b},${a})`
}

type Box = [number, number, number, number]
const LABEL_SLOTS: [number, number][] = [[0, -1], [1, 0], [-1, 0], [0, 1], [0.85, -0.85], [-0.85, -0.85], [0.85, 0.85], [-0.85, 0.85]]

export function TrackMap({ engine, clock, cars, accent, mini = false, trail = 'plain', roadColor, decorate, focus = null, showPitLane = false, lineup = null, follow = false, onSelect }: Props) {
  const box = useRef<HTMLDivElement>(null)
  const road = useRef<HTMLCanvasElement>(null)
  const top = useRef<HTMLCanvasElement>(null)
  const hits = useRef<{ code: string; x: number; y: number }[]>([])
  const carsRef = useRef(cars)
  const dirtyRef = useRef(true)
  const viewRef = useRef<View | null>(null)
  const followRef = useRef(follow)
  /** What the map was asked to show last, and the move towards it that is under way. */
  const aimRef = useRef<{ focus: Props['focus']; car: string; grid: string; from: View | null; since: number }>({ focus, car: '', grid: '', from: null, since: 0 })
  useEffect(() => {
    carsRef.current = cars
    dirtyRef.current = true
  }, [cars])
  useEffect(() => { followRef.current = follow }, [follow])

  useEffect(() => {
    const host = box.current!
    const rc = road.current!
    const cc = top.current!
    const rg = rc.getContext('2d')!
    const g = cc.getContext('2d')!
    const { race } = engine
    const L = race.track.lengthM
    const spots = new Map<string, { s: PosSample; x: number; y: number; on: boolean }>()
    const labels = new Map<string, { slot: number; alpha: number }>()
    const tp: TrackPoint = { x: 0, y: 0, z: 0, tx: 0, ty: 0, tz: 0 }
    const past = {} as PosSample
    const pedal = {} as CarSample
    const calm = window.matchMedia('(prefers-reduced-motion: reduce)')
    const stands = lineup && !mini ? standsOf(engine) : []
    const sides = new Map(stands.map((c) => [c.code, c.side]))
    let group: { me: string | null; cars: Stand[]; view: View } | null = null
    let whole: View = wholeView(engine, { w: 100, h: 100, dpr: 1 }, mini, focus)
    let v = whole
    /** 1 on the grid, 0 in the race. */
    let share = 0
    let moving = false
    let status: TrackStatus = 'green'
    let corners: Box[] = []
    let lastT = NaN

    const line = (from: number, to: number) => {
      const len = to >= from ? to - from : to + L - from
      const n = Math.max(2, Math.ceil((len * v.scale) / 3))
      rg.beginPath()
      for (let i = 0; i <= n; i++) {
        engine.trackAt(from + (len * i) / n, tp)
        const x = sx(v, tp.x, tp.y)
        const y = sy(v, tp.x, tp.y)
        i ? rg.lineTo(x, y) : rg.moveTo(x, y)
      }
    }

    /** One pixel to the right of the way the cars go. */
    const across = (s: number) => {
      engine.trackAt(s, tp)
      const dx = tp.tx * v.cos + tp.ty * v.sin
      const dy = tp.tx * v.sin - tp.ty * v.cos
      const m = Math.hypot(dx, dy) || 1
      return { x: -dy / m, y: dx / m }
    }
    /** Screen position on the centreline, moved `off` pixels to the right. */
    const onRoad = (s: number, off = 0) => {
      const n = across(s)
      return { x: sx(v, tp.x, tp.y) + n.x * off, y: sy(v, tp.x, tp.y) + n.y * off }
    }
    /** Where to draw a car that is at p. */
    const place = (car: MapCar, p: PosSample) => {
      if (car.lane) return onRoad(p.s, car.lane * v.road * 0.27)
      const x = sx(v, p.x, p.y)
      const y = sy(v, p.x, p.y)
      const off = share && (sides.get(car.code) ?? 0) * share * v.road * 0.27
      if (!off) return { x, y }
      const n = across(p.s)
      return { x: x + n.x * off, y: y + n.y * off }
    }

    const drawRoad = () => {
      const width = v.road
      rg.setTransform(v.dpr, 0, 0, v.dpr, 0, 0)
      rg.clearRect(0, 0, v.w, v.h)
      rg.lineJoin = rg.lineCap = 'round'

      if (race.track.pitLane && !mini) {
        const p = race.track.pitLane
        rg.beginPath()
        for (let i = 0; i < p.length; i += 3) {
          const x = sx(v, p[i], p[i + 1])
          const y = sy(v, p[i], p[i + 1])
          i ? rg.lineTo(x, y) : rg.moveTo(x, y)
        }
        rg.strokeStyle = showPitLane ? 'rgba(255,184,28,0.8)' : 'rgba(138,151,163,0.45)'
        rg.lineWidth = 2
        rg.stroke()
      }
      // A soft light under the road: the driver's colour, or the flag's.
      const flag = status === 'red' ? '#ff4655' : status === 'sc' || status === 'vsc' ? '#ffb81c' : null
      line(0, L - 0.01)
      rg.closePath()
      rg.strokeStyle = '#05070a'
      rg.lineWidth = width + 6
      const light = rgba(flag ?? accent, flag ? 0.8 : 0.4)
      if (!mini && moving) {
        // A blur on every frame is too slow. A few wide faint strokes look close to it.
        rg.strokeStyle = light
        for (const [grow, a] of [[46, 0.05], [36, 0.07], [27, 0.09], [18, 0.12], [11, 0.14]]) {
          rg.globalAlpha = a
          rg.lineWidth = width + grow
          rg.stroke()
        }
        rg.globalAlpha = 1
        rg.strokeStyle = '#05070a'
        rg.lineWidth = width + 6
      } else if (!mini) {
        rg.save()
        rg.shadowColor = light
        rg.shadowBlur = 26 * v.dpr
        rg.stroke()
        rg.restore()
      }
      rg.stroke()
      rg.strokeStyle = ROAD[status]
      rg.lineWidth = width
      rg.stroke()

      if (roadColor) {
        // Square ends: round ones would show where the shades meet once the road is wide.
        const step = focus ? 5 : 20
        rg.lineCap = 'butt'
        for (let s = 0; s < L; s += step) {
          const c = roadColor(s)
          if (!c) continue
          line(s, Math.min(L - 0.01, s + step + 1))
          rg.strokeStyle = c
          rg.stroke()
        }
        rg.lineCap = 'round'
      }
      if (!mini && !roadColor) {
        rg.strokeStyle = 'rgba(34,214,107,0.85)'
        rg.lineWidth = 2.5
        for (const z of race.track.drsZones) {
          line(z.startS, z.endS)
          rg.stroke()
        }
      }
      // Start and finish line.
      engine.trackAt(0, tp)
      const X = sx(v, tp.x, tp.y)
      const Y = sy(v, tp.x, tp.y)
      const nx = sx(v, tp.x - tp.ty, tp.y + tp.tx) - X
      const ny = sy(v, tp.x - tp.ty, tp.y + tp.tx) - Y
      const r = (width * (mini ? 1.4 : 1.15)) / (Math.hypot(nx, ny) || 1)
      rg.beginPath()
      rg.moveTo(X - nx * r, Y - ny * r)
      rg.lineTo(X + nx * r, Y + ny * r)
      rg.strokeStyle = '#fff'
      rg.lineWidth = mini ? 2 : 3
      rg.lineCap = 'butt'
      rg.stroke()
      if (mini) return
      if (share && lineup === 'grid' && group) {
        // A bracket ahead of each car, like the painted slots.
        rg.strokeStyle = `rgba(255,255,255,${0.75 * share})`
        rg.lineWidth = 2
        rg.lineJoin = 'miter'
        const half = width * 0.19
        const mid = width * 0.27
        for (const c of group.cars) {
          const nose = c.s + 12 / v.scale + 0.8
          const back = nose - Math.min(3, 9 / v.scale)
          rg.beginPath()
          for (const [i, [s, off]] of ([[back, -half], [nose, -half], [nose, half], [back, half]] as const).entries()) {
            const q = onRoad(s, c.side * mid + off)
            i ? rg.lineTo(q.x, q.y) : rg.moveTo(q.x, q.y)
          }
          rg.stroke()
        }
      }
      let marks: Box[] = []
      if (decorate) {
        rg.save()
        marks = decorate(rg, onRoad, { width, w: v.w, h: v.h, zoomed: focus != null })
        rg.restore()
      }

      // Corner numbers sit on the outside of each bend, and are dropped where two would touch.
      const placed: [number, number][] = []
      corners = []
      rg.font = `400 12px ${MONO}`
      rg.textAlign = 'center'
      rg.textBaseline = 'middle'
      rg.fillStyle = '#93a0ac'
      for (const c of race.track.corners) {
        const a = engine.trackAt(c.s - 35)
        const b = engine.trackAt(c.s)
        const d = engine.trackAt(c.s + 35)
        let ox = b.x * 2 - a.x - d.x
        let oy = b.y * 2 - a.y - d.y
        if (Math.hypot(ox, oy) < 2) {
          ox = b.ty
          oy = -b.tx
        }
        const cx = sx(v, b.x, b.y)
        const cy = sy(v, b.x, b.y)
        const dx = sx(v, b.x + ox, b.y + oy) - cx
        const dy = sy(v, b.x + ox, b.y + oy) - cy
        const q = (width / 2 + 17) / (Math.hypot(dx, dy) || 1)
        const lx = cx + dx * q
        const ly = cy + dy * q
        if (placed.some(([px, py]) => Math.hypot(px - lx, py - ly) < 20) || marks.some((b) => lx > b[0] - 11 && lx < b[0] + b[2] + 11 && ly > b[1] - 9 && ly < b[1] + b[3] + 9)) continue
        placed.push([lx, ly])
        corners.push([lx - 9, ly - 8, 18, 16])
        rg.fillText(`${c.number}${c.letter}`, lx, ly + 0.5)
      }
    }

    const drawTrail = (car: MapCar, t: number) => {
      const spot = spots.get(car.code)!
      const steps = trail === 'pedals' ? 60 : 26
      const span = TRAIL_S[trail]
      const wide = mini ? 4 : 8
      let px = spot.x
      let py = spot.y
      g.lineCap = trail === 'pedals' ? 'butt' : 'round'
      for (let i = 1; i <= steps; i++) {
        const at = t - (span * i) / steps
        const p = engine.pos(car.code, at, past)
        if (!p) break
        const { x, y } = place(car, p)
        const k = 1 - i / steps
        if (trail === 'pedals') {
          const c = engine.car(car.code, at, pedal)
          g.strokeStyle = c?.brake ? brakeColor(car.color) : (c?.throttle ?? 0) > 20 ? car.color : COAST
          g.globalAlpha = Math.min(1, k * 3)
          g.lineWidth = wide
        } else {
          g.strokeStyle = rgba(car.color, 0.8 * k)
          g.lineWidth = wide * (0.35 + 0.65 * k)
        }
        g.beginPath()
        g.moveTo(px, py)
        // A little overlap hides the seams between pieces.
        g.lineTo(x + (x - px) * 0.08, y + (y - py) * 0.08)
        g.stroke()
        px = x
        py = y
      }
      g.globalAlpha = 1
    }

    const drawLabels = (list: MapCar[], easing: boolean) => {
      // Corner numbers keep their space. On a small map only you and your rivals are named.
      const boxes: Box[] = [...corners]
      const near = share > 0.5
      const small = v.w < 480 && !near && !followRef.current
      const dots = [...spots.values()].filter((c) => c.on)
      for (const car of list) {
        const c = spots.get(car.code)!
        if (!c.on || (car.role === 'field' && (small || (car.quiet && !near)))) {
          labels.delete(car.code)
          continue
        }
        const big = car.role === 'me'
        const size = big ? 18 : car.role === 'near' ? 14 : 12
        const tw = size * 0.6 * 3
        const side = near ? (sides.get(car.code) ?? 0) : 0
        const off = side ? Math.max(big ? 14 : 9, v.road * 0.23 + 7) : big ? 20 : 13
        const known = labels.get(car.code) ?? { slot: -1, alpha: 0 }
        const at = (slot: number): Box => {
          const [dx, dy] = LABEL_SLOTS[slot]
          return [c.x + dx * (off + tw / 2) - tw / 2 - 2, c.y + dy * (off + size / 2 - 2) - size / 2 - 1, tw + 4, size + 2]
        }
        const free = (b: Box, slack: number) =>
          b[0] > 2 && b[1] > 2 && b[0] + b[2] < v.w - 2 && b[1] + b[3] < v.h - 2 &&
          boxes.every((q) => b[0] + b[2] - slack < q[0] || q[0] + q[2] - slack < b[0] || b[1] + b[3] - slack < q[1] || q[1] + q[3] - slack < b[1]) &&
          dots.every((d) => d === c || d.x < b[0] - 4 + slack || d.x > b[0] + b[2] + 4 - slack || d.y < b[1] - 4 + slack || d.y > b[1] + b[3] + 4 - slack)
        // Stay on the same side while it works, so labels ride along instead of hopping.
        let slot = known.slot >= 0 && free(at(known.slot), 3) ? known.slot : -1
        if (side && slot < 0) {
          // On the grid the name goes to the car's own side of the road.
          const n = across(spots.get(car.code)!.s.s)
          const out = LABEL_SLOTS.map(([dx, dy], i) => ({ i, k: (dx * n.x + dy * n.y) * side })).filter((o) => o.k > 0.5).sort((a, b) => b.k - a.k)
          slot = out.find((o) => free(at(o.i), 2))?.i ?? -1
        }
        for (let i = 0; i < LABEL_SLOTS.length && slot < 0; i++) if (free(at(i), 0)) slot = i
        if (slot < 0 && big) slot = Math.max(0, known.slot)
        if (slot < 0) {
          labels.delete(car.code)
          continue
        }
        known.alpha = easing ? known.alpha + (1 - known.alpha) * 0.18 : 1
        known.slot = slot
        labels.set(car.code, known)
        const b = at(slot)
        boxes.push(b)
        const x = b[0] + b[2] / 2
        const y = b[1] + b[3] / 2 + 1
        g.font = `600 ${size}px ${MONO}`
        g.textAlign = 'center'
        g.textBaseline = 'middle'
        g.lineJoin = 'round'
        g.lineWidth = 4
        g.globalAlpha = known.alpha * (car.dim ? 0.6 : 1)
        g.strokeStyle = 'rgba(5,7,10,0.9)'
        g.strokeText(car.code, x, y)
        g.fillStyle = big ? car.color : car.role === 'near' ? '#eef2f5' : '#a7b3be'
        g.fillText(car.code, x, y)
        g.globalAlpha = 1
      }
    }

    /** Where the map should look at t. */
    const look = (t: number): View => {
      if (mini) return whole
      const me = carsRef.current.find((c) => c.role === 'me')
      // Faster than 5 times, a map that moves with the car is only a blur.
      const p = followRef.current && me && clock.speed() <= 5 ? engine.pos(me.code, me.timeOf ? me.timeOf(t) : t, past) : null
      const base = p ? followView(whole, p.x, p.y) : whole
      share = stands.length ? gridShare(t, calm.matches) : 0
      if (share && group?.me !== (me?.code ?? null)) {
        const cars = groupOf(stands, me?.code ?? null)
        group = { me: me?.code ?? null, cars, view: gridView(engine, cars, whole) }
      }
      const goal = share ? blend(base, group!.view, share) : base
      // A change of subject is a move, so the eye keeps its place.
      const aim = aimRef.current
      const car = p ? me!.code : ''
      const grid = share ? group!.cars.map((c) => c.code).join() : aim.grid
      const cornered = aim.focus !== focus
      if (cornered || ((aim.car !== car || (aim.grid !== grid && aim.grid !== '')) && Math.abs(t - lastT) < 2)) {
        aim.from = calm.matches ? null : viewRef.current
        aim.since = performance.now()
      }
      Object.assign(aim, { focus, car, grid })
      const u = (performance.now() - aim.since) / 550
      if (u >= 1) aim.from = null
      return aim.from ? blend(aim.from, goal, 1 - (1 - u) ** 3) : goal
    }

    const paint = (t: number) => {
      const next = look(t)
      const moved = Math.abs(next.scale / v.scale - 1) > 1e-4 || Math.abs(next.ox - v.ox) > 0.05 || Math.abs(next.oy - v.oy) > 0.05 || next.w !== v.w || next.h !== v.h
      const settle = moving && !moved
      const st = engine.statusAt(t)
      if (moved || settle || st !== status) {
        moving = moved
        status = st
        viewRef.current = v = next
        dirtyRef.current = true
        drawRoad()
      }
      if (t === lastT && !dirtyRef.current) return
      const easing = Math.abs(t - lastT) < 2 && (moving || !dirtyRef.current)
      lastT = t
      dirtyRef.current = false
      g.setTransform(v.dpr, 0, 0, v.dpr, 0, 0)
      g.clearRect(0, 0, v.w, v.h)

      const list = carsRef.current
      for (const car of list) {
        let c = spots.get(car.code)
        if (!c) spots.set(car.code, (c = { s: {} as PosSample, x: 0, y: 0, on: false }))
        const p = engine.pos(car.code, car.timeOf ? car.timeOf(t) : t, c.s)
        c.on = p != null
        if (p) Object.assign(c, place(car, p))
      }
      for (const car of list) if (car.role === 'me' && spots.get(car.code)!.on) drawTrail(car, car.timeOf ? car.timeOf(t) : t)

      const r = mini ? 2.6 : 5 + 1.5 * share
      for (let i = list.length - 1; i >= 0; i--) {
        const car = list[i]
        const c = spots.get(car.code)!
        if (!c.on) continue
        if (car.role === 'me') {
          const R = mini ? 5 : car.lane ? 8.5 : 10
          const halo = g.createRadialGradient(c.x, c.y, R * 0.6, c.x, c.y, R * 2.7)
          halo.addColorStop(0, rgba(car.color, 0.55))
          halo.addColorStop(1, rgba(car.color, 0))
          g.fillStyle = halo
          g.beginPath()
          g.arc(c.x, c.y, R * 2.7, 0, 7)
          g.fill()
          g.beginPath()
          g.arc(c.x, c.y, R, 0, 7)
          g.fillStyle = car.ring ? '#05070a' : car.color
          g.fill()
          g.lineWidth = mini ? 1.5 : car.ring ? 4 : 2.5
          g.strokeStyle = car.ring ? car.color : '#fff'
          g.stroke()
          continue
        }
        g.beginPath()
        g.arc(c.x, c.y, car.role === 'near' ? r + (mini ? 0.6 : 1.5) : r, 0, 7)
        g.globalAlpha = car.dim ? 0.55 : 1
        g.fillStyle = car.color
        g.fill()
        g.lineWidth = mini ? 1 : 1.5
        g.strokeStyle = '#05070a'
        g.stroke()
        g.globalAlpha = 1
      }
      hits.current = list.filter((c) => spots.get(c.code)!.on).map((c) => ({ code: c.code, x: spots.get(c.code)!.x, y: spots.get(c.code)!.y }))
      if (!mini) drawLabels(list, easing)
    }

    const resize = () => {
      const w = host.clientWidth
      const h = host.clientHeight
      if (!w || !h) return
      const dpr = Math.min(2, window.devicePixelRatio || 1)
      for (const c of [rc, cc]) {
        c.width = Math.round(w * dpr)
        c.height = Math.round(h * dpr)
      }
      whole = wholeView(engine, { w, h, dpr }, mini, focus)
      group = null
      // A new size is a cut, unless the subject changed with it.
      const was = viewRef.current
      if (was && (was.w !== w || was.h !== h) && aimRef.current.focus === focus) aimRef.current.from = null
      moving = false
      dirtyRef.current = true
      viewRef.current = v = look(clock.now())
      drawRoad()
      paint(clock.now())
    }
    status = engine.statusAt(clock.now())
    const ro = new ResizeObserver(resize)
    ro.observe(host)
    resize()
    const off = clock.onFrame(paint)
    // Canvas text falls back silently until the web font is in.
    let gone = false
    void document.fonts?.load(`600 14px ${MONO}`).then(() => {
      if (gone) return
      dirtyRef.current = true
      drawRoad()
    })
    return () => {
      gone = true
      off()
      ro.disconnect()
    }
  }, [engine, clock, accent, mini, trail, roadColor, decorate, focus, showPitLane, lineup])

  const pick = (e: React.MouseEvent) => {
    const b = box.current!.getBoundingClientRect()
    let best: { code: string; d: number } | null = null
    for (const h of hits.current) {
      const d = Math.hypot(h.x - (e.clientX - b.left), h.y - (e.clientY - b.top))
      if (d < 24 && (!best || d < best.d)) best = { code: h.code, d }
    }
    return best?.code
  }
  return (
    <div ref={box} className="rp-map" role="img" aria-label={`Track map of ${engine.race.circuit}. The timing tower lists the same cars.`}
      onClick={mini ? undefined : (e) => { const c = pick(e); if (c) onSelect?.(c) }}
      onMouseMove={mini ? undefined : (e) => { box.current!.style.cursor = pick(e) ? 'pointer' : '' }}>
      <canvas ref={road} />
      <canvas ref={top} />
    </div>
  )
}
