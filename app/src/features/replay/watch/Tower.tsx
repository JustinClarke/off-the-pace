// Timing tower. Rows slide when the order changes; the gap digits are written straight to the page, not through React.
import { memo, useEffect, useMemo, useRef, useState } from 'react'
import type { Engine } from '../core/engine'
import { fmtGap, fmtLapsDown, tyreInfo } from '../core/format'
import type { Compound, DriverInfo, ReplayClock } from '../core/types'
import { createSmoother, useLive, type LiveStore } from './live'

export function Tyre({ c, season }: { c: Compound | null; season: number }) {
  if (!c) return <span className="rp-tyre" title="Tyre: no data">?</span>
  const t = tyreInfo(c, season)
  return <span className="rp-tyre" style={{ '--tyre': t.color } as React.CSSProperties} title={`${t.name} tyre`}>{t.letter}</span>
}

type Mode = 'leader' | 'ahead'
interface RowProps {
  info: DriverInfo
  index: number
  mine: boolean
  state: 'pit' | 'out' | 'none' | 'run'
  compound: Compound | null
  age: number | null
  season: number
  onSelect: (code: string) => void
  gapRef: (code: string, el: HTMLSpanElement | null) => void
}
const Row = memo(function Row({ info, index, mine, state, compound, age, season, onSelect, gapRef }: RowProps) {
  const { code } = info
  return (
    <li style={{ transform: `translateY(calc(${index} * var(--row)))` }}>
      <button type="button" className={`rp-row ${mine ? 'rp-mine' : ''} ${state === 'out' || state === 'none' ? 'rp-out' : ''}`} onClick={() => onSelect(code)}
        tabIndex={mine ? 0 : -1} aria-pressed={mine} aria-label={`${index + 1}. ${info.name}, ${info.team}${state === 'out' ? ', out of the race' : state === 'none' ? ', no data' : ''}. Ride with this car.`}>
        <span className="rp-row-pos">{index + 1}</span>
        <i style={{ background: info.color }} />
        <b>{code}</b>
        <span className="rp-row-gap" ref={(el) => gapRef(code, el)} />
        {state === 'out' || state === 'none' ? <span className="rp-row-age" /> : <Tyre c={compound} season={season} />}
        {state !== 'out' && state !== 'none' && <span className="rp-row-age">{age ?? '–'}</span>}
      </button>
    </li>
  )
})

export function Tower({ engine, clock, live, driver, onSelect }: { engine: Engine; clock: ReplayClock; live: LiveStore; driver: string; onSelect: (code: string) => void }) {
  const snap = useLive(live)
  const [mode, setMode] = useState<Mode>('leader')
  const cells = useRef(new Map<string, HTMLSpanElement>())
  const list = useRef<HTMLDivElement>(null)
  const infos = useMemo(() => new Map(engine.race.drivers.map((d) => [d.code, d])), [engine])
  const gapRef = useMemo(() => (code: string, el: HTMLSpanElement | null) => void (el ? cells.current.set(code, el) : cells.current.delete(code)), [])

  useEffect(() => {
    const ease = new Map(engine.race.drivers.map((d) => [d.code, createSmoother()]))
    let last = 0
    const write = () => {
      const { rows, phase, status, official } = live.get()
      const now = new Map(engine.order(clock.now()).map((r) => [r.code, r]))
      rows.forEach((shown, i) => {
        const el = cells.current.get(shown.code)
        const r = now.get(shown.code)
        if (!el || !r) return
        const raw = mode === 'leader' || official ? r.gapLeader : i ? engine.gap(r.code, rows[i - 1].code, clock.now()) : 0
        const v = ease.get(r.code)!(raw)
        let text: string
        const info = infos.get(r.code)!
        // Why a car has no data is not ours to say.
        if (!info.hasTelemetry) text = phase === 'grid' ? '' : 'NO DATA'
        else if (r.retired) text = 'OUT'
        else if (official && info.status === 'Disqualified') text = 'DSQ'
        else if (phase === 'grid') text = ''
        else if (r.inPit && status !== 'red') text = 'IN PIT'
        else if (i === 0) text = official ? 'WINNER' : 'LEADER'
        else if (mode === 'leader' && r.lapsDown > 0) text = fmtLapsDown(r.lapsDown)
        else text = v == null ? '–' : fmtGap(v)
        if (el.textContent !== text) el.textContent = text
        el.classList.toggle('rp-pit', text === 'IN PIT')
      })
    }
    write()
    const off = clock.onFrame(() => {
      const w = performance.now()
      if (w - last < 250) return
      last = w
      write()
    })
    const offLive = live.subscribe(() => queueMicrotask(write))
    return () => { off(); offLive() }
  }, [engine, clock, live, mode, infos])

  // Keep your car in view when the tower scrolls.
  const index = snap.rows.findIndex((r) => r.code === driver)
  useEffect(() => {
    const el = list.current
    if (!el || el.scrollHeight <= el.clientHeight + 2) return
    const row = el.scrollHeight / snap.rows.length
    const y = index * row
    if (y < el.scrollTop + row || y > el.scrollTop + el.clientHeight - 2 * row) el.scrollTo({ top: y - el.clientHeight / 2 + row / 2, behavior: 'smooth' })
  }, [index, snap.rows.length])

  // Rows are not in race order in the page, so Tab stops only at your car and the arrow keys, which change car, take the focus along.
  useEffect(() => {
    if (list.current?.contains(document.activeElement)) list.current.querySelector<HTMLElement>('[aria-pressed="true"]')?.focus({ preventScroll: true })
  }, [driver])

  // Rows keep their place in the page and only move by transform, so the slide is cheap.
  const byCode = useMemo(() => [...snap.rows].sort((a, b) => (a.code < b.code ? -1 : 1)), [snap.rows])
  const at = new Map(snap.rows.map((r, i) => [r.code, i]))
  return (
    <section className="rp-tower" aria-label="Running order">
      <div className="rp-tower-head">
        {snap.phase === 'grid' ? <span className="rp-label">Starting grid</span> : snap.official ? <span className="rp-label">Final result</span> : <span />}
        {snap.phase !== 'grid' && !snap.official && (
          <button type="button" className="rp-label rp-gapmode" onClick={() => setMode(mode === 'leader' ? 'ahead' : 'leader')}
            aria-label={`Gaps are to ${mode === 'leader' ? 'the leader' : 'the car ahead'}. Press to change.`}>
            Gap to the <u>{mode === 'leader' ? 'leader' : 'car ahead'}</u>
          </button>
        )}
      </div>
      <div className="rp-tower-list" ref={list}>
        <ol style={{ height: `calc(${snap.rows.length} * var(--row))` }}>
          {byCode.map((r) => (
            <Row key={r.code} info={infos.get(r.code)!} index={at.get(r.code)!} mine={r.code === driver} state={!infos.get(r.code)!.hasTelemetry ? 'none' : r.retired ? 'out' : r.inPit ? 'pit' : 'run'}
              compound={r.compound} age={r.tyreAge} season={engine.race.season} onSelect={onSelect} gapRef={gapRef} />
          ))}
        </ol>
      </div>
      <div className="rp-tower-foot rp-label">Tyre, and its age in laps</div>
    </section>
  )
}
