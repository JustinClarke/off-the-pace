// The whole race on one line. Two copies are stacked: a plain one for what is ahead, and a full one cut off at the playhead,
// so nothing from the future can show.
import { useEffect, useMemo, useRef, useState } from 'react'
import type { Engine } from '../core/engine'
import { fmtClock, STATUS_LABEL, tyreInfo } from '../core/format'
import { startOf } from '../core/start'
import type { Moment, ReplayClock } from '../core/types'
import { useLive, type LiveStore } from './live'
import { leadIn } from './moments'

interface Props { engine: Engine; clock: ReplayClock; live: LiveStore; driver: string; moments: Moment[]; onSeek: (t: number) => void }

/** How near a press must be to count as on a mark. */
const HIT_PX = 4

const BAND = { yellow: 'rgba(255,184,28,0.35)', sc: '#ffb81c', vsc: '#ffb81c', red: '#ff4655', green: 'transparent' }

export function Timeline({ engine, clock, live, driver, moments, onSeek }: Props) {
  const { race } = engine
  const from = race.tStart
  const span = race.tEnd - race.tStart
  const pct = (t: number) => ((Math.min(race.tEnd, Math.max(from, t)) - from) / span) * 100
  const bar = useRef<HTMLDivElement>(null)
  const past = useRef<HTMLDivElement>(null)
  const head = useRef<HTMLDivElement>(null)
  const [tip, setTip] = useState<{ x: number; t: number } | null>(null)
  const snap = useLive(live)

  useEffect(() => {
    let was = NaN
    const paint = (t: number) => {
      if (t === was) return
      was = t
      const p = ((t - from) / span) * 100
      if (past.current) past.current.style.clipPath = `inset(-20px ${100 - p}% -20px -20px)`
      if (head.current) head.current.style.left = `${p}%`
    }
    paint(clock.now())
    return clock.onFrame(paint)
  }, [clock, from, span])

  const lapTicks = useMemo(() => engine.lapStarts.map((t, i) => ({ lap: i + 1, t })).filter((l) => l.lap === 1 || l.lap % 10 === 0), [engine])
  const stints = useMemo(() => {
    const rows = race.drivers.some((d) => d.code === driver && d.hasTelemetry) ? race.stints.filter((s) => s.d === driver) : []
    return rows.map((s) => ({ s, t0: engine.lapRow(driver, s.lapFrom)?.tStart ?? null, t1: engine.lapRow(driver, s.lapTo)?.tEnd ?? race.tEnd })).filter((x) => x.t0 != null)
  }, [race, engine, driver])

  const timeAt = (x: number) => {
    const r = bar.current!.getBoundingClientRect()
    return from + Math.min(1, Math.max(0, (x - r.left) / r.width)) * span
  }
  /** Where the press began, and whether it has become a drag. */
  const drag = useRef<{ x: number; on: boolean } | null>(null)
  /** Pressing on a mark goes to just before that moment. */
  const pressAt = (x: number) => {
    const r = bar.current!.getBoundingClientRect()
    const away = (m: Moment) => Math.abs(r.left + (pct(m.t) / 100) * r.width - x)
    const m = moments.reduce<Moment | null>((best, m) => (away(m) <= HIT_PX && (!best || away(m) < away(best)) ? m : best), null)
    return m ? leadIn(m, race.tStart) : timeAt(x)
  }
  const now = clock.now()
  const near = tip ? moments.filter((m) => m.t <= now && Math.abs(pct(m.t) - pct(tip.t)) < 0.6).sort((a, b) => Math.abs(a.t - tip.t) - Math.abs(b.t - tip.t))[0] : null
  const status = tip && tip.t <= now ? engine.statusAt(tip.t) : 'green'

  return (
    <div className="rp-timeline">
      <div ref={bar} className="rp-tl-hit" role="slider" tabIndex={0} aria-label="Race position"
        aria-valuemin={Math.round(from)} aria-valuemax={Math.round(race.tEnd)} aria-valuenow={Math.round(now)}
        aria-valuetext={`Lap ${snap.lap} of ${race.scheduledLaps}, ${fmtClock(now)}`}
        onKeyDown={(e) => {
          if (e.key !== 'Home' && e.key !== 'End') return
          e.preventDefault()
          onSeek(e.key === 'Home' ? from : race.tEnd)
        }}
        onPointerDown={(e) => {
          drag.current = { x: e.clientX, on: false }
          e.currentTarget.setPointerCapture(e.pointerId)
          onSeek(pressAt(e.clientX))
        }}
        onPointerMove={(e) => {
          const t = timeAt(e.clientX)
          setTip({ x: pct(t), t })
          const d = drag.current
          if (d && (d.on ||= Math.abs(e.clientX - d.x) > HIT_PX)) onSeek(t)
        }}
        onPointerUp={() => { drag.current = null }}
        onPointerCancel={() => { drag.current = null }}
        onPointerLeave={() => setTip(null)}>
        <div className="rp-tl-lane">
          {/* Ahead: every moment looks the same, and flags and stops are not drawn. */}
          {moments.map((m) => <i key={m.id} className="rp-tl-tick" style={{ left: `${pct(m.t)}%` }} />)}
          <div className="rp-tl-bar" />
        </div>
        <div className="rp-tl-lane rp-tl-past" ref={past} aria-hidden="true">
          <div className="rp-tl-cover" />
          <div className="rp-tl-bar" />
          {race.status.filter((s) => s.status !== 'green').map((s, i) => (
            <i key={i} className="rp-tl-band" style={{ left: `${pct(s.t0)}%`, width: `${Math.max(0.15, pct(s.t1) - pct(s.t0))}%`, background: BAND[s.status] }} />
          ))}
          {moments.map((m) => <i key={m.id} className={`rp-tl-tick rp-done ${m.drivers.includes(driver) ? 'rp-own' : ''}`} style={{ left: `${pct(m.t)}%` }} />)}
          {stints.map(({ s, t0, t1 }) => (
            <i key={s.n} className="rp-tl-stint" style={{ left: `${pct(t0!)}%`, width: `calc(${pct(t1) - pct(t0!)}% - 2px)`, background: s.compound ? tyreInfo(s.compound, race.season).color : 'var(--rp-dim)' }} />
          ))}
        </div>
        {lapTicks.map((l) => <span key={l.lap} className="rp-tl-lap" style={{ left: `${pct(l.t)}%` }}>{l.lap === 1 ? 'Lap 1' : l.lap}</span>)}
        <div className="rp-tl-head" ref={head} />
        {tip && (
          <div className="rp-tl-tip" style={{ left: `clamp(90px, ${tip.x}%, calc(100% - 90px))` }}>
            <b>{tip.t < 0 ? startOf(race).place : `Lap ${engine.raceLapAt(tip.t)}`}</b> {fmtClock(tip.t)}
            {status !== 'green' && <span className="rp-tl-flag" data-s={status}>{STATUS_LABEL[status]}</span>}
            {near && <span>{near.title}</span>}
          </div>
        )}
      </div>
    </div>
  )
}
