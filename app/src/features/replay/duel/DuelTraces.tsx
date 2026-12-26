// Speed, throttle, brake and time gap against distance. One cursor, tied to the cars; drag anywhere to move them.
import { useEffect, useRef } from 'react'
import { hexToRgb } from '../core/format'
import type { ReplayClock } from '../core/types'
import { plotBlocks, plotLine, type Rect } from '../watch/traces'
import type { Comparison, ZoneGain } from './compare'
import { LANES, laneTops } from './lanes'
import { readAt, STEP_M } from './lap'
import type { Twin } from './twin'

const MONO = '"IBM Plex Mono", ui-monospace, monospace'
const PAD_R = 36

interface Props {
  c: Comparison
  twin: Twin
  clock: ReplayClock
  codes: [string, string]
  colors: [string, string]
  top: ZoneGain[]
  focus: { from: number; to: number } | null
  /** Gap taken as zero while one corner is watched. */
  level: number
  size: keyof typeof LANES
  onSeek: (s: number) => void
}

export function DuelTraces({ c, twin, clock, codes, colors, top, focus, level, size, onSeek }: Props) {
  const box = useRef<HTMLDivElement>(null)
  const base = useRef<HTMLCanvasElement>(null)
  const over = useRef<HTMLCanvasElement>(null)
  const phone = size === 'phone'
  const lanes = LANES[size]
  const at = laneTops(lanes)
  const L = c.a.s[c.a.s.length - 1]
  const from = focus?.from ?? 0
  const to = focus?.to ?? L
  const padL = phone ? 14 : 8

  useEffect(() => {
    const host = box.current!
    const g = base.current!.getContext('2d')!
    const o = over.current!.getContext('2d')!
    const { a, b, gap, zones } = c
    const axis = { from, to }
    let w = 0, h = 0, dpr = 1
    const rect = (y: number, hh: number): Rect => ({ x: padL, y, w: w - padL - PAD_R, h: hh })
    const X = (s: number) => padL + ((s - from) / (to - from)) * (w - padL - PAD_R)
    const i0 = Math.max(0, Math.floor(from / STEP_M))
    const n = Math.min(a.s.length, Math.ceil(to / STEP_M) + 1) - i0
    let vMin = Infinity, vMax = -Infinity, gMin = 0, gMax = 0
    for (let i = i0; i < i0 + n; i++) {
      for (const v of [a.speed[i], b.speed[i]]) if (!Number.isNaN(v)) { vMin = Math.min(vMin, v); vMax = Math.max(vMax, v) }
      if (!Number.isNaN(gap[i])) { gMin = Math.min(gMin, gap[i] - level); gMax = Math.max(gMax, gap[i] - level) }
    }
    vMin = Math.floor((vMin - 8) / 20) * 20
    vMax = Math.ceil((vMax + 4) / 20) * 20
    // A tiny gap must look tiny: the scale never shrinks below a tenth either way.
    const room = Math.max(0.2, gMax - gMin) * 0.1
    const lo = Math.min(-0.05, gMin) - room
    const hi = Math.max(0.05, gMax) + room
    const line = (v: Float64Array, f: (x: number) => number) => ({ n, at: (i: number) => a.s[i0 + i], value: (i: number) => (Number.isNaN(v[i0 + i]) ? null : Math.max(0, Math.min(1, f(v[i0 + i])))) })
    const rgba = (hex: string, k: number) => { const [r, gg, bb] = hexToRgb(hex); return `rgba(${r},${gg},${bb},${k})` }
    const speedOf = (v: number) => (v - vMin) / (vMax - vMin)
    const gapY = (v: number) => at.gap + lanes.gap * (1 - (v - lo) / (hi - lo))

    const drawBase = () => {
      g.setTransform(dpr, 0, 0, dpr, 0, 0)
      g.clearRect(0, 0, w, h)
      g.save()
      g.beginPath()
      g.rect(padL - 1, 0, w - padL - PAD_R + 2, h)
      g.clip()
      // Corners: a hairline where each begins, its number over the slowest point, and light behind the ones that were won.
      g.font = `400 12px ${MONO}`
      g.textAlign = 'center'
      g.textBaseline = 'middle'
      let lastX = -99
      const named = [...zones].sort((p, q) => Number(top.includes(q)) - Number(top.includes(p)))
      const taken: number[] = []
      for (const z of zones) {
        if (top.includes(z)) {
          g.fillStyle = rgba(colors[z.winner!], 0.13)
          g.fillRect(X(z.fromM), 16, X(z.toM) - X(z.fromM), h - 16)
        }
        const x = X(z.fromM)
        if (x - lastX > 3) { g.fillStyle = '#1c252f'; g.fillRect(Math.round(x), 16, 1, h - 16); lastX = x }
      }
      for (const z of named) {
        if (z.apexM == null || z.apexM < from || z.apexM > to) continue
        const x = X(z.apexM)
        const half = g.measureText(z.short).width / 2 + 5
        if (taken.some((q) => Math.abs(q - x) < half * 2) || x < padL + half - 4 || x > w - PAD_R - half + 6) continue
        taken.push(x)
        g.fillStyle = top.includes(z) ? colors[z.winner!] : '#8a97a3'
        g.font = `${top.includes(z) ? 600 : 400} 12px ${MONO}`
        g.fillText(z.short, x, 8)
      }

      const sp = rect(at.speed, lanes.speed)
      const th = rect(at.throttle, lanes.throttle)
      const half = (lanes.brake - 3) / 2
      const br = [rect(at.brake, half), rect(at.brake + half + 3, half)]
      g.fillStyle = 'rgba(255,255,255,0.07)'
      for (const r of [sp, th]) g.fillRect(r.x, r.y + r.h, r.w, 1)
      g.fillStyle = 'rgba(255,255,255,0.05)'
      for (const r of br) g.fillRect(r.x, r.y, r.w, r.h)

      // A few numbers for scale, at the right edge.
      g.restore()
      g.font = `400 12px ${MONO}`
      g.textAlign = 'left'
      g.fillStyle = '#8a97a3'
      for (const v of [100, 200, 300]) {
        if (v < vMin + 6 || v > vMax - 4) continue
        const y = sp.y + sp.h * (1 - speedOf(v))
        g.fillStyle = '#8a97a3'
        g.fillText(String(v), w - PAD_R + 6, y)
        g.fillStyle = 'rgba(255,255,255,0.09)'
        g.fillRect(sp.x, Math.round(y), sp.w, 1)
      }
      g.fillStyle = '#8a97a3'
      const big = Math.abs(hi) > Math.abs(lo) ? hi : lo
      const tick = [2, 1, 0.5, 0.2, 0.1, 0.05].find((k) => k <= Math.abs(big) * 0.92) ?? 0.05
      g.fillText(String(tick), w - PAD_R + 6, gapY(Math.sign(big) * tick))
      g.fillText('0', w - PAD_R + 6, gapY(0) + (Math.abs(gapY(0) - gapY(tick)) < 14 ? (big > 0 ? 6 : -6) : 0))
      g.save()
      g.beginPath()
      g.rect(padL - 1, 0, w - padL - PAD_R + 2, h)
      g.clip()

      // The rival is dashed and drawn first; yours is the solid line on top.
      g.lineJoin = 'round'
      g.setLineDash([6, 3])
      plotLine(g, sp, axis, line(b.speed, speedOf), colors[1], 2)
      plotLine(g, th, axis, line(b.throttle, (v) => v / 100), colors[1], 1.75)
      g.setLineDash([])
      plotLine(g, th, axis, line(a.throttle, (v) => v / 100), colors[0], 1.75)
      plotLine(g, sp, axis, line(a.speed, speedOf), colors[0], 2)
      plotBlocks(g, br[0], axis, line(a.brake, (v) => v), colors[0])
      plotBlocks(g, br[1], axis, line(b.brake, (v) => v), colors[1])
      // Rungs, as on the road: the rival's mark without colour.
      g.save()
      g.beginPath()
      g.rect(br[1].x, br[1].y, br[1].w, br[1].h)
      g.clip()
      g.fillStyle = 'rgba(5,7,10,0.6)'
      for (let x = padL; x < w; x += 5) g.fillRect(x, br[1].y, 1.5, br[1].h)
      g.restore()

      // Gap: above the line you are ahead, below it the rival is.
      const zero = gapY(0)
      const gr = rect(at.gap, lanes.gap)
      for (const k of [0, 1] as const) {
        g.save()
        g.beginPath()
        g.rect(gr.x, k ? zero : gr.y - 4, gr.w, k ? gr.y + gr.h + 4 - zero : zero - gr.y + 4)
        g.clip()
        g.beginPath()
        let open = false
        let x = 0
        for (let i = i0; i < i0 + n; i++) {
          if (Number.isNaN(gap[i])) break
          x = X(a.s[i])
          if (!open) { g.moveTo(x, zero); open = true }
          g.lineTo(x, gapY(gap[i] - level))
        }
        if (open) { g.lineTo(x, zero); g.closePath(); g.fillStyle = rgba(colors[k], 0.3); g.fill() }
        g.restore()
      }
      g.fillStyle = 'rgba(238,242,245,0.4)'
      g.fillRect(gr.x, Math.round(zero), gr.w, 1)
      plotLine(g, gr, axis, line(gap, (v) => (v - level - lo) / (hi - lo)), '#eef2f5', 2)

      if (!c.complete && c.reachedM < to) {
        const x = X(Math.max(from, c.reachedM))
        g.fillStyle = 'rgba(5,7,10,0.8)'
        g.fillRect(x, 0, w - x, h)
        g.fillStyle = '#33424f'
        g.fillRect(x, 0, 1, h)
        if (w - PAD_R - x > 130) {
          g.fillStyle = '#93a0ac'
          g.font = `400 12px ${MONO}`
          g.textAlign = 'center'
          g.fillText('not reached yet', (x + w - PAD_R) / 2, h / 2)
          g.textAlign = 'left'
        }
      }
      g.restore()
      ;[a, b].forEach((lap, k) => {
        if (lap.hasCar) return
        g.font = `400 12px ${MONO}`
        g.textAlign = 'left'
        g.fillStyle = '#b7c2cc'
        g.fillText(`${codes[k]}: no data`, padL + 6, br[k].y + br[k].h / 2 + 1)
      })
      if (phone) {
        g.font = `400 12px ${MONO}`
        g.fillStyle = '#93a0ac'
        g.textAlign = 'left'
        for (const [name, y] of [['Throttle', at.throttle], ['Brake', at.brake], ['Gap', at.gap]] as const) {
          g.strokeStyle = '#0a0e13'
          g.lineWidth = 5
          g.strokeText(name, padL, y - 8)
          g.fillText(name, padL, y - 8)
        }
      }
    }

    let lastT = NaN
    const paint = (t: number) => {
      if (t === lastT || !w) return
      lastT = t
      o.setTransform(dpr, 0, 0, dpr, 0, 0)
      o.clearRect(0, 0, w, h)
      const s = twin.at(0, t)
      const x = X(Math.max(from, Math.min(to, s)))
      o.fillStyle = '#ffffff'
      o.fillRect(x - 0.75, 16, 1.5, h - 16)
      for (const k of [1, 0] as const) {
        const here = twin.at(k, t)
        const lap = k ? b : a
        const v = readAt(lap, lap.speed, here)
        if (Number.isNaN(v) || here < from || here > to) continue
        o.beginPath()
        o.arc(X(here), at.speed + lanes.speed * (1 - speedOf(v)), 4.5, 0, 7)
        o.fillStyle = k ? '#05070a' : colors[0]
        o.fill()
        o.lineWidth = 2
        o.strokeStyle = k ? colors[1] : '#ffffff'
        o.stroke()
      }
      const now = readAt(a, gap, s)
      if (!Number.isNaN(now)) {
        o.beginPath()
        o.arc(x, gapY(now - level), 4, 0, 7)
        o.fillStyle = '#eef2f5'
        o.fill()
      }
      host.setAttribute('aria-valuenow', String(Math.round(s)))
      host.setAttribute('aria-valuetext', `${Math.round(s)} metres into the lap`)
    }
    const ro = new ResizeObserver(() => {
      w = host.clientWidth
      h = host.clientHeight
      dpr = Math.min(2, window.devicePixelRatio || 1)
      for (const q of [base.current!, over.current!]) {
        q.width = Math.round(w * dpr)
        q.height = Math.round(h * dpr)
      }
      lastT = NaN
      drawBase()
      paint(clock.now())
    })
    ro.observe(host)
    let gone = false
    void document.fonts?.load(`600 12px ${MONO}`).then(() => { if (!gone && w) drawBase() })
    const off = clock.onFrame(paint)
    return () => { gone = true; off(); ro.disconnect() }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- lanes and at follow from size
  }, [c, twin, clock, codes, colors, top, from, to, level, size])

  const drag = useRef(false)
  const seek = (e: React.PointerEvent) => {
    const r = box.current!.getBoundingClientRect()
    const f = (e.clientX - r.left - padL) / (r.width - padL - PAD_R)
    onSeek(from + Math.max(0, Math.min(1, f)) * (to - from))
  }
  return (
    <div ref={box} className="rp-du-plot" style={{ height: at.total }} role="slider" tabIndex={0} aria-label="Place on the lap. Left and right arrows move both cars." aria-valuemin={Math.round(from)} aria-valuemax={Math.round(to)} aria-valuenow={0}
      onPointerDown={(e) => { drag.current = true; e.currentTarget.setPointerCapture(e.pointerId); seek(e) }}
      onPointerMove={(e) => { if (drag.current) seek(e) }}
      onPointerUp={() => { drag.current = false }} onPointerCancel={() => { drag.current = false }}>
      <canvas ref={base} />
      <canvas ref={over} />
    </div>
  )
}
