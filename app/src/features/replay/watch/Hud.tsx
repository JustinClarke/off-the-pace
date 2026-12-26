// The driver's instruments. Everything that moves is written from the clock; React only renders the frame around it.
import { useEffect, useRef, useState } from 'react'
import type { Engine } from '../core/engine'
import { fmtGap, hexToRgb, tyreInfo } from '../core/format'
import type { CarSample, DriverInfo, ReplayClock } from '../core/types'
import { flagWords } from './result'
import { createSmoother, gapTrend, useLive, type LiveStore } from './live'
import { Tyre } from './Tower'
import { plotBlocks, plotLine } from './traces'

const WINDOW_S = 10
const MAX_KMH = 350

interface Props { engine: Engine; clock: ReplayClock; live: LiveStore; info: DriverInfo; accent: string; infos: Map<string, DriverInfo>; onSelect: (code: string) => void }

const set = (el: HTMLElement | null, text: string) => { if (el && el.textContent !== text) el.textContent = text }

function Traces({ engine, clock, code, accent, ready }: { engine: Engine; clock: ReplayClock; code: string; accent: string; ready: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const c = ref.current!
    const g = c.getContext('2d')!
    let w = 0, h = 0, dpr = 1, lastT = NaN
    const [r, gg, b] = hexToRgb(accent)
    const out = {} as CarSample
    const draw = (t: number) => {
      if (t === lastT || !w) return
      lastT = t
      g.setTransform(dpr, 0, 0, dpr, 0, 0)
      g.clearRect(0, 0, w, h)
      // Narrow: labels go above their lanes, so the lines keep the full width.
      const over = w < 330
      const L = over ? 0 : 68
      const R = 10
      const lane = (y: number, hh: number) => ({ x: L, y, w: w - L - R, h: hh })
      const head = over ? 15 : 0
      const gap = over ? 4 : 9
      const brakeH = over ? 9 : Math.max(9, h * 0.13)
      const free = h - brakeH - gap * 2 - head * 3
      const speed = lane(head + 2, free * 0.5 - 2)
      const thr = lane(speed.y + speed.h + gap + head, free * 0.5)
      const brk = lane(h - brakeH, brakeH - 1)
      g.font = '400 12px "IBM Plex Mono", monospace'
      g.textBaseline = 'middle'
      g.fillStyle = '#9aa6b1'
      for (const [name, r] of [['Speed', speed], ['Throttle', thr], ['Brake', brk]] as const) g.fillText(name, 0, over ? r.y - 8 : r.y + r.h / 2)
      g.fillStyle = 'rgba(255,255,255,0.05)'
      g.fillRect(brk.x, brk.y, brk.w, brk.h)
      g.fillRect(thr.x, thr.y + thr.h - 1, thr.w, 1)
      g.fillRect(speed.x, speed.y + speed.h - 1, speed.w, 1)
      if (!ready) return
      // Points sit on the source's own samples plus the live edge, so the shape scrolls without shimmering.
      const axis = { from: t - WINDOW_S, to: t }
      const first = Math.floor(axis.from * engine.hz)
      const n = Math.floor(t * engine.hz) - first + 2
      const at = (i: number) => Math.max(axis.from, Math.min(t, (first + i) / engine.hz))
      const pick = (f: (s: CarSample) => number | null) => ({ n, at, value: (i: number) => { const s = engine.car(code, at(i), out); return s ? f(s) : null } })
      plotLine(g, speed, axis, pick((s) => (s.speed == null ? null : Math.min(1, s.speed / MAX_KMH))), '#eef2f5', 2)
      plotLine(g, thr, axis, pick((s) => (s.throttle == null ? null : s.throttle / 100)), accent, 2, `rgba(${r},${gg},${b},0.22)`)
      plotBlocks(g, brk, axis, pick((s) => (s.brake == null ? null : s.brake ? 1 : 0)), '#ffffff')
      const now = engine.car(code, t, out)
      if (!now) return
      const dot = (y: number, color: string) => { g.beginPath(); g.arc(w - R, y, 3.5, 0, 7); g.fillStyle = color; g.fill() }
      if (now.speed != null) dot(speed.y + speed.h * (1 - Math.min(1, now.speed / MAX_KMH)), '#fff')
      if (now.throttle != null) dot(thr.y + thr.h * (1 - now.throttle / 100), accent)
    }
    const ro = new ResizeObserver(() => {
      w = c.clientWidth
      h = c.clientHeight
      dpr = Math.min(2, window.devicePixelRatio || 1)
      c.width = Math.round(w * dpr)
      c.height = Math.round(h * dpr)
      lastT = NaN
      draw(clock.now())
    })
    ro.observe(c)
    const off = clock.onFrame(draw)
    return () => { off(); ro.disconnect() }
  }, [engine, clock, code, accent, ready])
  return <canvas ref={ref} className="rp-traces" role="img" aria-label="Speed, throttle and brake over the last ten seconds" />
}

/** One of the two cars you are racing. */
function Rival({ engine, clock, me, other, side, info, onSelect }: { engine: Engine; clock: ReplayClock; me: string; other: string | null; side: 'ahead' | 'behind'; info: DriverInfo | null; onSelect: (c: string) => void }) {
  const gapEl = useRef<HTMLSpanElement>(null)
  const noteEl = useRef<HTMLSpanElement>(null)
  useEffect(() => {
    if (!other) return
    const ease = createSmoother()
    const easeTrend = createSmoother(1, 0.25)
    let last = 0
    const write = (t: number) => {
      const [back, front] = side === 'ahead' ? [me, other] : [other, me]
      const v = ease(engine.gap(back, front, t))
      set(gapEl.current, v == null ? '–' : v.toFixed(1))
      const d = easeTrend(gapTrend(engine, back, front, t))
      const note = noteEl.current
      if (!note) return
      if (d == null || Math.abs(d) > 30) {
        set(note, '')
        note.dataset.tone = ''
        return
      }
      const good = side === 'ahead' ? d < 0 : d > 0
      const flat = Math.abs(d) < 0.05
      note.dataset.tone = flat ? '' : good ? 'gain' : 'loss'
      const how = side === 'ahead' ? (d < 0 ? 'closing' : 'losing') : d > 0 ? 'pulling away' : 'being caught'
      set(note, flat ? 'steady' : `${how} ${Math.abs(d).toFixed(1)} s/lap`)
    }
    write(clock.now())
    return clock.onFrame((t) => {
      const w = performance.now()
      if (w - last < 250) return
      last = w
      write(t)
    })
  }, [engine, clock, me, other, side])
  return (
    <button type="button" className="rp-rival" disabled={!other} onClick={() => other && onSelect(other)}
      aria-label={other ? `Car ${side}: ${info?.name}. Ride with this car.` : `No car ${side}`}>
      <span className="rp-label">{side === 'ahead' ? 'Ahead' : 'Behind'}</span>
      {other ? (
        <>
          <span className="rp-rival-who"><i style={{ background: info?.color }} />{other}</span>
          <span className="rp-rival-gap"><span ref={gapEl} /><small>s</small></span>
          <span className="rp-rival-note" ref={noteEl} />
        </>
      ) : <span className="rp-rival-none">Clear road</span>}
    </button>
  )
}

export function Hud({ engine, clock, live, info, accent, infos, onSelect }: Props) {
  const snap = useLive(live)
  const { code } = info
  const [load, setLoad] = useState<{ code: string; state: 'ready' | 'failed' } | null>(null)
  const [tries, setTries] = useState(0)
  const ready = engine.carLoaded(code)
  const failed = !info.hasTelemetry || (load?.code === code && load.state === 'failed')
  const speedEl = useRef<HTMLSpanElement>(null)
  const gearEl = useRef<HTMLSpanElement>(null)
  const rpmEl = useRef<HTMLSpanElement>(null)
  const rpmBar = useRef<HTMLDivElement>(null)
  const drsEl = useRef<HTMLSpanElement>(null)

  useEffect(() => {
    if (!info.hasTelemetry) return
    let live = true
    engine.loadCar(code).then(() => live && setLoad({ code, state: 'ready' }), () => live && setLoad({ code, state: 'failed' }))
    return () => { live = false }
  }, [engine, code, info.hasTelemetry, tries])

  useEffect(() => {
    const out = {} as CarSample
    let last = 0
    let maxRpm = 12000
    const write = (t: number) => {
      const s = engine.car(code, t, out)
      set(speedEl.current, s?.speed == null ? '–' : String(Math.round(s.speed)))
      set(gearEl.current, s?.gear == null ? '–' : s.gear === 0 ? 'N' : String(s.gear))
      set(rpmEl.current, s?.rpm == null ? '–' : (Math.round(s.rpm / 100) * 100).toLocaleString('en-GB'))
      if (s?.rpm) maxRpm = Math.max(maxRpm, s.rpm)
      if (rpmBar.current) rpmBar.current.style.transform = `scaleX(${s?.rpm == null ? 0 : Math.min(1, Math.max(0, (s.rpm - 4000) / (maxRpm - 4000)))})`
      const d = drsEl.current
      if (d) {
        d.dataset.on = s?.drs === 2 ? 'open' : s?.drs === 1 ? 'ready' : ''
        set(d, s?.drs === 2 ? 'DRS open' : s?.drs === 1 ? 'DRS ready' : 'DRS shut')
        d.style.visibility = s?.drs == null ? 'hidden' : ''
      }
    }
    write(clock.now())
    return clock.onFrame((t) => {
      const w = performance.now()
      if (w - last < 66) return
      last = w
      write(t)
    })
  }, [engine, clock, code, ready])

  const { me } = snap
  const none = !info.hasTelemetry
  const flag = me && snap.finished ? flagWords(engine, me, snap.official) : null
  const tyre = me?.compound ? tyreInfo(me.compound, engine.race.season) : null
  return (
    <section className="rp-hud" aria-label={`${info.name}, live`}>
      <div className="rp-hud-who">
        <div className="rp-display rp-hud-pos" data-wide={(me?.pos ?? 0) > 9 || (me?.retired && !none) || undefined}>
          {none && snap.phase !== 'grid' ? '–' : me?.retired ? 'OUT' : `P${me?.pos ?? '–'}`}
        </div>
        <div className="rp-hud-name">
          <b className="rp-display">{info.name.split(' ').slice(1).join(' ') || info.name}</b>
          <span>{info.team}</span>
          <span className="rp-hud-tyre">
            {none ? 'No data in this race' : me?.retired ? `Stopped on lap ${snap.myLap}` : <><Tyre c={me?.compound ?? null} season={engine.race.season} />{tyre ? `${tyre.name}, ${me?.tyreAge == null ? 'age unknown' : `${me.tyreAge} ${me.tyreAge === 1 ? 'lap' : 'laps'}`}` : 'Tyre: no data'}</>}
          </span>
        </div>
      </div>
      <div className="rp-hud-speed">
        <span className="rp-display" ref={speedEl}>–</span>
        <small className="rp-label">km/h</small>
      </div>
      <div className="rp-hud-gear">
        <div className="rp-hud-gearbox"><span className="rp-display" ref={gearEl}>–</span><small className="rp-label">Gear</small></div>
        <div className="rp-hud-rpm"><span className="rp-mono" ref={rpmEl}>–</span><small className="rp-label">rpm</small></div>
        <div className="rp-rpmbar"><div ref={rpmBar} /></div>
        <span className="rp-drs" ref={drsEl} title="DRS: a flap in the rear wing that opens on straights for extra speed" />
      </div>
      <div className="rp-hud-traces">
        {(!failed || none) && <Traces engine={engine} clock={clock} code={code} accent={accent} ready={ready} />}
        {none && <p className="rp-hud-nodata">No data</p>}
        {failed && !none && <div className="rp-hud-nodata"><div className="rp-hud-again" role="status">Did not load<button type="button" className="rp-btn rp-line" onClick={() => { setLoad(null); setTries((n) => n + 1) }}>Try again</button></div></div>}
        {!failed && !ready && <p className="rp-hud-nodata">Loading {code}’s car data…</p>}
      </div>
      <div className="rp-hud-rivals">
        {snap.finished ? (
          <div className="rp-hud-done"><span className="rp-label">{snap.official ? 'Final result' : 'At the flag'}</span><b className="rp-display" data-long={(flag?.place.length ?? 0) > 5 || undefined}>{flag?.place}</b>
            <span>{flag?.note ?? (me && me.pos > 1 ? (me.lapsDown ? `${me.lapsDown} ${me.lapsDown === 1 ? 'lap' : 'laps'} behind` : me.gapLeader ? `${fmtGap(me.gapLeader)} s to ${snap.official ? 'the winner' : 'first'}` : '') : flag?.verb === 'wins' ? 'Race winner' : '')}</span></div>
        ) : none ? (
          <div className="rp-hud-done"><span>Pick another car to ride with</span></div>
        ) : (
          <>
            <Rival key={`a${snap.ahead?.code}`} engine={engine} clock={clock} me={code} other={snap.ahead?.code ?? null} side="ahead" info={snap.ahead ? infos.get(snap.ahead.code)! : null} onSelect={onSelect} />
            <Rival key={`b${snap.behind?.code}`} engine={engine} clock={clock} me={code} other={snap.behind?.code ?? null} side="behind" info={snap.behind ? infos.get(snap.behind.code)! : null} onSelect={onSelect} />
          </>
        )}
      </div>
    </section>
  )
}
