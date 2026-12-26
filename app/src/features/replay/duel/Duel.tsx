// Two laps, one road: who was quicker, by how much, and where. Everything shown comes from laps the viewer has reached.
import { Component, lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react'
import { useSearchParams } from 'react-router-dom'
import './duel.css'
import { createClock } from '../core/clock'
import type { Engine } from '../core/engine'
import { accent as toAccent, fmtLapTime, inkOn, surname, tyreInfo } from '../core/format'
import type { CameraView, ReplayClock } from '../core/types'
import { Icon } from '../watch/icons'
import { useMedia } from '../watch/live'
import { Tyre } from '../watch/Tower'
import { TrackMap, type MapCar } from '../watch/TrackMap'
import { driven, lapsFor, parsePick, writePick, type Pick } from './choose'
import { rivalColor } from './colors'
import { compareLaps, decisive, type Comparison, type ZoneGain } from './compare'
import { LapPanel, RivalPanel } from './DuelPanels'
import { DuelTraces } from './DuelTraces'
import { caveats, type Caveat } from './fair'
import { LANES, laneTops } from './lanes'
import { readAt, STEP_M, traceLap } from './lap'
import { decorate, rivalRuns, roadColor } from './road'
import { sceneOf } from './scene'
import { createTwin, type Twin } from './twin'
import { cornerSentence, gainText, headline, limitText, type Names } from './words'

// Fetched only when a 3D view is asked for.
const OnboardView = lazy(() => import('../onboard/OnboardView'))

const VIEWS: { id: CameraView; name: string }[] = [
  { id: 'onboard', name: 'Onboard' }, { id: 'chase', name: 'Chase' }, { id: 'heli', name: 'Helicopter' }, { id: 'map', name: 'Map' },
]
/** In the address, so a shared link opens on the same picture. */
const VIEW_KEY = 'dview'

/** What lies over the 3D view: the small map with its margin, and the words below. The sizes are in duel.css. */
const COVER = { wide: { w: 222, h: 162 }, tablet: { w: 172, h: 132 }, phone: { w: 0, h: 42 } }
/** Height at the bottom of the picture that the rival's label keeps clear of. Read while drawing, so it is not state. */
const footroom = () => { let px = 56; return { get: () => px, set: (to: number) => { px = to } } }

const SPEEDS = [0.25, 0.5, 1, 4]
const speedName = (x: number) => `${x}×`
const calm = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches

/** The rival's mark is hollow with rungs, yours is solid: the same two marks on the map, the traces and the names. */
export function Mark({ side, color }: { side: 0 | 1; color: string }) {
  return <i className="rp-du-mark" data-side={side} style={{ '--c': color } as React.CSSProperties} aria-hidden="true" />
}

/** The stretch to replay for one corner: from just before the braking to where most of the gain is in. */
function watchRange(c: Comparison, z: ZoneGain): { from: number; to: number } {
  const start = readAt(c.a, c.gap, z.fromM)
  let to = z.toM
  for (let s = z.fromM; s < z.toM; s += STEP_M) {
    if ((readAt(c.a, c.gap, s) - start) / z.gainS < 0.9) continue
    to = s
    break
  }
  const least = z.apexM == null ? z.fromM + 200 : z.apexM + 160
  return { from: Math.max(0, z.fromM - 60), to: Math.min(z.toM, Math.max(to + 30, least)) }
}

interface Props { engine: Engine; driver: string; /** The race time the viewer has reached. */ t: number; onLeave: () => void }

export default function Duel({ engine, driver, t, onLeave }: Props) {
  const [params, setParams] = useSearchParams()
  // By what the address says about the laps: changing the view must not start the lap again.
  const asked = ['duel', 'dlap', 'dvs'].map((k) => `${k}=${params.get(k) ?? ''}`).join('&')
  const pick = useMemo(() => parsePick(engine, driver, t, new URLSearchParams(asked)), [engine, driver, t, asked])
  const view = VIEWS.find((v) => v.id === params.get(VIEW_KEY))?.id ?? 'map'
  const onView = useCallback((v: CameraView) => setParams((p) => { const q = new URLSearchParams(p); if (v === 'map') q.delete(VIEW_KEY); else q.set(VIEW_KEY, v); return q }, { replace: true }), [setParams])
  if (!pick) {
    return (
      <main className="rp-root rp-gate" role="alert">
        <h1 className="rp-display">No lap to compare yet</h1>
        <p>A duel needs a lap that both cars have started. Go back and play a little further.</p>
        <button type="button" className="rp-btn rp-solid" onClick={onLeave} autoFocus>Back to the race</button>
      </main>
    )
  }
  return <Versus engine={engine} driver={driver} t={t} pick={pick} view={view} onView={onView} onLeave={onLeave} onPick={(p) => setParams((q) => writePick(new URLSearchParams(q), p, driver), { replace: true })} />
}

/** True once each car's speed and pedal data is in, or known to be missing. */
function useCars(engine: Engine, codes: string[]): boolean {
  const [failed, setFailed] = useState<string[]>([])
  const [, landed] = useState(0)
  const key = [...new Set(codes)].join()
  const has = useCallback((code: string) => engine.race.drivers.find((d) => d.code === code)?.hasTelemetry ?? false, [engine])
  useEffect(() => {
    let live = true
    for (const code of key.split(',')) {
      if (engine.carLoaded(code) || !has(code)) continue
      engine.loadCar(code).then(() => { if (live) landed((n) => n + 1) }, () => { if (live) setFailed((f) => [...f, code]) })
    }
    return () => { live = false }
  }, [engine, key, has])
  return key.split(',').every((c) => engine.carLoaded(c) || !has(c) || failed.includes(c))
}

/** Whether the viewer last used a pointer or the Tab key. A button that was only clicked keeps focus, and Space should still play. */
function useByPointer() {
  const last = useRef(false)
  useEffect(() => {
    const press = () => { last.current = true }
    const tab = (e: KeyboardEvent) => { if (e.key === 'Tab') last.current = false }
    window.addEventListener('pointerdown', press, true)
    window.addEventListener('keydown', tab, true)
    return () => {
      window.removeEventListener('pointerdown', press, true)
      window.removeEventListener('keydown', tab, true)
    }
  }, [])
  return last
}

const NO_3D: Record<string, string> = {
  'webgl-unavailable': 'The 3D view does not work on this device, so you have the map.',
  'webgl-lost': 'The 3D view stopped, so you have the map.',
}

/** The 3D view may fail (no WebGL, a lost connection): the map takes over. */
class Guard extends Component<{ onError: (e: unknown) => void; children: ReactNode }, { broken: boolean }> {
  state = { broken: false }
  static getDerivedStateFromError() { return { broken: true } }
  componentDidCatch(e: unknown) { this.props.onError(e) }
  render() { return this.state.broken ? null : this.props.children }
}

function Views({ view, no3d, onView }: { view: CameraView; no3d: boolean; onView: (v: CameraView) => void }) {
  return (
    <nav className="rp-views" aria-label="Camera">
      {VIEWS.map((v) => (
        <button key={v.id} type="button" className={`rp-btn ${view === v.id ? 'rp-on' : ''}`} aria-pressed={view === v.id} disabled={no3d && v.id !== 'map'} title="Press V for the next view" onClick={() => onView(v.id)}>{v.name}</button>
      ))}
    </nav>
  )
}

function Versus({ engine, driver, t, pick, view: asked, onView, onLeave, onPick }: { engine: Engine; driver: string; t: number; pick: Pick; view: CameraView; onView: (v: CameraView) => void; onLeave: () => void; onPick: (p: Pick) => void }) {
  const { race } = engine
  const phone = useMedia('(max-width: 760px)')
  const tablet = useMedia('(max-width: 1200px)')
  const size = phone ? 'phone' : tablet ? 'tablet' : 'wide'
  const byPointer = useByPointer()
  const own = pick.rival === driver
  const [panel, setPanel] = useState<'rival' | 'lap' | null>(null)
  const [tab, setTab] = useState<'where' | 'traces' | 'laps'>('where')
  const [no3d, setNo3d] = useState<string | null>(null)
  const view = no3d ? 'map' : asked
  const views = <Views view={view} no3d={no3d != null} onView={onView} />
  const infoOf = useCallback((code: string) => race.drivers.find((d) => d.code === code)!, [race])
  const me = infoOf(driver)
  const rival = infoOf(pick.rival)

  const colors = useMemo((): [string, string] => { const mine = toAccent(me.color); return [mine, rivalColor(mine, rival.color)] }, [me, rival])
  const names = useMemo((): Names => (own ? [`Lap ${pick.lap}`, `Lap ${pick.vs}`] : [surname(me.name), surname(rival.name)]), [own, pick, me, rival])
  const codes = useMemo((): [string, string] => (own ? [`L${pick.lap}`, `L${pick.vs}`] : [driver, pick.rival]), [own, pick, driver])

  const ready = useCars(engine, [driver, pick.rival])
  const c = useMemo(() => {
    const a = traceLap(engine, driver, pick.lap, t)
    const b = traceLap(engine, pick.rival, pick.vs, t)
    return a && b && ready ? compareLaps(a, b, race.track.corners, race.track.sectorS) : null
  }, [engine, driver, pick, t, race, ready])
  const top = useMemo(() => (c ? decisive(c) : []), [c])
  const notes = useMemo(() => (c ? caveats(engine, c, names, (code) => surname(infoOf(code).name), t) : []), [engine, c, names, infoOf, t])
  const words = useMemo(() => (c ? headline(c, names) : null), [c, names])

  const laps = useMemo(() => (own ? lapsFor(engine, driver, driver, t).filter((n) => n > pick.vs) : lapsFor(engine, driver, pick.rival, t)), [engine, driver, pick, own, t])
  const step = (d: 1 | -1) => {
    const next = laps[laps.indexOf(pick.lap) + d]
    if (next) onPick({ ...pick, lap: next, vs: own ? pick.vs : next })
  }

  const style = { '--drv': colors[0], '--drv-ink': inkOn(colors[0]), '--riv': colors[1] } as React.CSSProperties
  const unfair = notes.filter((n) => n.level === 'unfair')

  const lapHead = (
    <div className="rp-du-lap">
      <button type="button" className="rp-btn" aria-label="Lap before" disabled={!laps.includes(pick.lap) || laps[0] === pick.lap} onClick={() => step(-1)}><Icon name="back" /></button>
      <button type="button" className="rp-du-lapname rp-display" onClick={() => setPanel('lap')} aria-label={`Lap ${pick.lap}${own ? ` against lap ${pick.vs}` : ''}. Choose another lap.`}>
        Lap {pick.lap}
      </button>
      <button type="button" className="rp-btn" aria-label="Lap after" disabled={!laps.length || laps[laps.length - 1] === pick.lap} onClick={() => step(1)}><Icon name="next" /></button>
      <button type="button" className="rp-btn rp-line rp-du-rival" onClick={() => setPanel('rival')} aria-label={`Against ${own ? `their own lap ${pick.vs}` : rival.name}. Change rival.`}><Mark side={1} color={colors[1]} /><span>{own ? (size === 'tablet' ? `v L${pick.vs}` : `v lap ${pick.vs}`) : phone ? surname(rival.name) : `v ${pick.rival}`}</span><Icon name="swap" size={16} /></button>
    </div>
  )

  return (
    <main className="rp-root rp-duel" data-view={view} style={style}>
      <h1 className="rp-sr">Duel: {me.name} against {own ? 'their own earlier lap' : rival.name}, {race.name} {race.season}</h1>
      <header className="rp-bar">
        <button type="button" className="rp-btn rp-du-back" aria-label="Back to the race" onClick={onLeave}><Icon name="back" /><span>Back to the race</span></button>
        <span className="rp-du-title"><span className="rp-chip"><span>Duel</span></span><span className="rp-race">{race.name}<small>{race.season}</small></span></span>
        {!phone && views}
        <span className="rp-gapfill" />
        <CopyLink />
      </header>

      <section className="rp-du-say" aria-label="Result">
        {lapHead}
        {words ? (
          <div className="rp-du-head" aria-live="polite">
            <p className="rp-display rp-du-claim" style={{ color: c!.winner == null ? undefined : colors[c!.winner] }}>{words.lead}<span>{words.tail}</span></p>
            {!c!.complete && <p className="rp-du-sofar">So far on this lap, {Math.round((c!.reachedM / race.track.lengthM) * 100)}% of the way round.</p>}
            {phone && unfair[0] && <Warning notes={notes} short />}
            <p className="rp-du-where">{words.where}</p>
          </div>
        ) : <p className="rp-label rp-du-load">Lining up the laps</p>}
        {(!phone || tab === 'laps') && (
          <div className="rp-du-detail">
            <div className="rp-du-who">
              <WhoRow side={0} color={colors[0]} code={codes[0]} name={own ? `This lap, ${surname(me.name)}` : me.name} lap={c?.a ?? null} engine={engine} t={t} />
              <WhoRow side={1} color={colors[1]} code={codes[1]} name={own ? 'Earlier lap' : rival.name} lap={c?.b ?? null} engine={engine} t={t} />
            </div>
            {c && <Sectors c={c} names={names} colors={colors} codes={codes} ends={race.track.sectorS} />}
            {notes.length > 0 && <Warning notes={notes} />}
          </div>
        )}
      </section>

      {c && <Stage key={`${pick.rival} ${pick.lap} ${pick.vs}`} {...{ engine, c, top, codes, names, colors, phone, size, tab, setTab, onLeave, byPointer, view, onView, no3d, setNo3d }} views={phone ? views : null} blocked={panel != null} sectorS={race.track.sectorS} />}

      {panel === 'rival' && <RivalPanel engine={engine} me={driver} t={t} pick={pick} onClose={() => setPanel(null)} onPick={(p) => { setPanel(null); onPick(p) }} />}
      {panel === 'lap' && <LapPanel engine={engine} me={driver} t={t} pick={pick} laps={laps} onClose={() => setPanel(null)} onPick={(p) => { setPanel(null); onPick(p) }} />}
    </main>
  )
}

function CopyLink() {
  const [done, setDone] = useState<'no' | 'yes' | 'failed'>('no')
  useEffect(() => {
    if (done === 'no') return
    const id = window.setTimeout(() => setDone('no'), 2500)
    return () => window.clearTimeout(id)
  }, [done])
  const copy = () => { (navigator.clipboard?.writeText(window.location.href) ?? Promise.reject(new Error('no clipboard'))).then(() => setDone('yes'), () => setDone('failed')) }
  return (
    <button type="button" className="rp-btn rp-du-copy" aria-label={done === 'yes' ? 'Link copied' : done === 'failed' ? 'Copy it from the address bar' : 'Copy link'} onClick={copy}>
      <Icon name="link" /><span aria-live="polite">{done === 'yes' ? 'Link copied' : done === 'failed' ? 'Copy it from the address bar' : 'Copy link'}</span>
    </button>
  )
}

function Warning({ notes, short }: { notes: Caveat[]; short?: boolean }) {
  const unfair = notes.some((n) => n.level === 'unfair')
  if (short) return <p className="rp-du-warn" data-level="unfair"><b>Not an even fight.</b> {notes[0].text}</p>
  return (
    <div className="rp-du-warn" data-level={unfair ? 'unfair' : 'note'}>
      <b>{unfair ? 'Not an even fight' : 'Bear in mind'}</b>
      <ul>{notes.map((n) => <li key={n.text}>{n.text}</li>)}</ul>
    </div>
  )
}

function WhoRow({ side, color, code, name, lap, engine, t }: { side: 0 | 1; color: string; code: string; name: string; lap: Comparison['a'] | null; engine: Engine; t: number }) {
  const row = lap?.row
  const tyre = row?.compound ? tyreInfo(row.compound, engine.race.season).name : null
  const share = lap ? driven(engine, lap.code, lap.lap, t) : 0
  const age = row?.tyreAge == null ? 'age: no data' : `${row.tyreAge} ${row.tyreAge === 1 ? 'lap' : 'laps'}`
  return (
    <div className="rp-du-car" title={name}>
      <Mark side={side} color={color} />
      <b className="rp-mono" style={{ color }}>{code}<span className="rp-sr"> {name}</span></b>
      {row && <span className="rp-du-tyre"><Tyre c={row.compound} season={engine.race.season} />{tyre ? <span><span className="rp-du-tname">{tyre}, </span>{age}</span> : 'Tyre: no data'}</span>}
      <span className="rp-mono rp-du-time">{!lap ? '' : share < 1 ? 'on it now' : fmtLapTime(lap.timeS)}</span>
    </div>
  )
}

/** Official sector times: a check on the corners above that does not use the samples. */
function Sectors({ c, names, colors, codes, ends }: { c: Comparison; names: Names; colors: [string, string]; codes: [string, string]; ends: [number, number] | null }) {
  const rows = ([['s1', ends?.[0]], ['s2', ends?.[1]], ['s3', c.complete ? 0 : Infinity]] as const).map(([k, end]) => {
    const a = c.a.row[k], b = c.b.row[k]
    const seen = end != null && end <= c.reachedM
    return { k, d: seen && a != null && b != null ? b - a : null, seen }
  })
  return (
    <dl className="rp-du-sectors" aria-label="Official sector times">
      {rows.map(({ k, d, seen }, i) => {
        const w = d == null || Math.abs(d) < 0.0005 ? null : d > 0 ? 0 : 1
        return (
          <div key={k} title={w == null ? undefined : `${names[w]} was quicker in sector ${i + 1}`}>
            <dt>Sector {i + 1}</dt>
            <dd className="rp-mono" style={{ color: w == null ? undefined : colors[w] }}>{d == null ? (seen ? 'no data' : '–') : w == null ? 'level' : `${codes[w]} ${Math.abs(d).toFixed(3)}`}</dd>
          </div>
        )
      })}
    </dl>
  )
}

interface StageProps {
  engine: Engine; c: Comparison; top: ZoneGain[]; codes: [string, string]; names: Names; colors: [string, string]; phone: boolean; size: keyof typeof LANES
  tab: 'where' | 'traces' | 'laps'; setTab: (t: 'where' | 'traces' | 'laps') => void
  blocked: boolean; onLeave: () => void; byPointer: React.RefObject<boolean>; sectorS: [number, number] | null
  view: CameraView; onView: (v: CameraView) => void; views: ReactNode; /** Why there is no 3D view. */ no3d: string | null; setNo3d: (why: string) => void
}

function Stage({ engine, c, top, codes, names, colors, phone, size, tab, setTab, blocked, onLeave, byPointer, view, onView, views, no3d, setNo3d }: StageProps) {
  const twin = useMemo(() => createTwin(engine, c, codes), [engine, c, codes])
  const clock = useMemo(() => createClock({ tStart: 0, tEnd: twin.endT }), [twin])
  useEffect(() => () => clock.dispose(), [clock])
  const state = useSyncExternalStore(clock.onChange, () => `${clock.playing()} ${clock.speed()}`)
  const [playing, speed] = [state.startsWith('true'), Number(state.split(' ')[1])]
  const [watch, setWatch] = useState<number | null>(null)
  const zone = watch == null ? null : top[watch]
  const focus = useMemo(() => (zone ? watchRange(c, zone) : null), [c, zone])
  const level = zone ? readAt(c.a, c.gap, zone.fromM) : 0

  // Both cars leave the line together as the page opens, unless the viewer asked for less motion.
  useEffect(() => { if (!calm()) clock.play() }, [clock])

  const span = useCallback((r: { from: number; to: number }) => ({ t0: twin.timeOf(0, r.from), t1: Math.max(twin.timeOf(0, r.to), twin.timeOf(1, r.to)) }), [twin])
  const open = useCallback((i: number) => {
    const z = top[i]
    if (!z) return
    twin.levelAt(z.fromM)
    const { t0, t1 } = span(watchRange(c, z))
    setWatch(i)
    clock.setSpeed(t1 - t0 <= 6 ? 0.25 : 0.5)
    clock.seek(t0)
    clock.play()
  }, [c, top, twin, clock, span])
  const close = useCallback(() => {
    const s = twin.at(0, clock.now())
    twin.levelAt(null)
    setWatch(null)
    clock.pause()
    clock.setSpeed(1)
    clock.seek(twin.timeOf(0, s))
  }, [twin, clock])

  // Round again when both cars are through.
  useEffect(() => {
    if (!focus) return
    const { t0, t1 } = span(focus)
    return clock.onFrame((t) => { if (clock.playing() && (t >= t1 || t < t0 - 0.01)) clock.seek(t0) })
  }, [clock, focus, span])

  const act = useMemo(() => {
    const lo = focus ? span(focus).t0 : 0
    const hi = focus ? span(focus).t1 : twin.endT
    const go = (t: number) => clock.seek(Math.max(lo, Math.min(hi - 0.001, t)))
    return {
      toggle: () => { if (clock.playing()) return clock.pause(); if (clock.now() >= hi - 0.01) clock.seek(lo); clock.play() },
      restart: () => { clock.seek(lo); clock.play() },
      nudge: (d: number) => go(clock.now() + d * (focus ? 0.1 : 0.5)),
      to: (s: number) => go(twin.timeOf(0, s)),
      corner: (d: 1 | -1) => {
        const s = twin.at(0, clock.now())
        const marks = c.zones.map((z) => z.fromM)
        const next = d === 1 ? marks.find((m) => m > s + 8) : [...marks].reverse().find((m) => m < s - 20)
        if (next != null) go(twin.timeOf(0, next))
      },
    }
  }, [clock, twin, focus, span, c])

  // Listens ahead of the race player's own keys and keeps them from reaching it: the race stays exactly where it is.
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return
      const el = e.target as HTMLElement
      e.stopPropagation()
      if (el.closest?.('input, textarea, select')) return
      if (blocked) return
      const keys: Record<string, () => void> = {
        ' ': act.toggle, ArrowLeft: () => (e.shiftKey ? act.corner(-1) : act.nudge(-1)), ArrowRight: () => (e.shiftKey ? act.corner(1) : act.nudge(1)),
        1: () => open(0), 2: () => open(1), 3: () => open(2), Home: act.restart, Escape: () => (watch == null ? onLeave() : close()), d: onLeave,
        v: () => { if (!no3d) onView(VIEWS[(VIEWS.findIndex((x) => x.id === view) + 1) % VIEWS.length].id) },
      }
      const fn = keys[e.key.length === 1 ? e.key.toLowerCase() : e.key]
      if (!fn || (e.key === ' ' && !byPointer.current && el.closest?.('button, a'))) return
      e.preventDefault()
      fn()
    }
    window.addEventListener('keydown', key, true)
    return () => window.removeEventListener('keydown', key, true)
  }, [act, open, close, watch, onLeave, blocked, byPointer, view, onView, no3d])

  const paint = useMemo(() => roadColor(c, colors), [c, colors])
  const marks = useMemo(() => decorate(c, top, codes, colors, zone), [c, top, codes, colors, zone])
  const cars = useMemo((): MapCar[] => [
    { code: codes[0], color: colors[0], role: 'me', lane: -1 },
    { code: codes[1], color: colors[1], role: 'me', lane: 1, ring: true },
  ], [codes, colors])

  const [foot] = useState(footroom)
  const scene = useMemo(() => sceneOf(c, twin, codes, colors, engine.race.season, { ...COVER[size], foot: foot.get }), [c, twin, codes, colors, engine, size, foot])
  const in3d = view !== 'map'

  // The key wraps with the names and the width, so its height is measured: the caption and the rival's label sit above it.
  const stageEl = useRef<HTMLElement>(null)
  useEffect(() => {
    const el = stageEl.current, key = el?.querySelector<HTMLElement>('.rp-du-key')
    if (!in3d || phone || !el || !key) return
    const fit = () => { el.style.setProperty('--key', `${key.offsetHeight}px`); foot.set(key.offsetHeight + (el.clientWidth < 360 ? 52 : 34)) }
    const seen = new ResizeObserver(fit)
    seen.observe(key)
    fit()
    return () => { seen.disconnect(); el.style.removeProperty('--key'); foot.set(56) }
  }, [in3d, phone, foot])

  const traces = <DuelTraces {...{ c, twin, clock, codes, colors, top, focus, level, size }} onSeek={act.to} />
  return (
    <>
      <section ref={stageEl} className="rp-du-stage" data-watch={zone != null} data-part={!c.complete} data-view={view} aria-label="The lap">
        {in3d && (
          <div className="rp-3d" data-place="stage">
            <Guard onError={(e) => setNo3d(NO_3D[(e as { kind?: string }).kind ?? ''] ?? 'The 3D view did not load, so you have the map.')}>
              <Suspense fallback={<p className="rp-3dload rp-label">Building the track</p>}>
                <OnboardView engine={engine} clock={clock} driver={codes[0]} view={view} versus={scene} cue={watch} />
              </Suspense>
            </Guard>
          </div>
        )}
        {/* A phone has no room for a second picture. */}
        {!(in3d && phone) && <div className={in3d ? 'rp-mapbox' : 'rp-du-map'} data-place="inset"><TrackMap engine={twin.engine} clock={clock} cars={cars} accent="#2a3540" roadColor={paint} decorate={marks} focus={focus} mini={in3d} /></div>}
        {in3d && !phone && <button type="button" className="rp-inset" onClick={() => onView('map')} aria-label="Put the map on the stage"><span className="rp-label"><Icon name="swap" size={14} />Map</span></button>}
        {views}
        {no3d && <p className="rp-no3d">{no3d}</p>}
        {zone && (
          <div className="rp-du-loop">
            <div><b className="rp-display">{zone.corners.length ? zone.label : 'Run to the first corner'}</b><span>{phone ? 'Level at the dashed line.' : `${speedName(speed)} speed, on repeat. Both cars start level at the dashed line.`}</span></div>
            <button type="button" className="rp-btn rp-line" onClick={close}>Whole lap</button>
          </div>
        )}
        {(!zone || in3d) && <Key names={names} colors={colors} part={!c.complete} data={c.a.hasCar && c.b.hasCar} brakes={in3d} />}
        {phone && tab !== 'traces' && <Readout {...{ c, twin, clock, codes, colors, level }} />}
      </section>

      {phone && (
        <div className="rp-du-tabs" role="tablist" aria-label="More about this lap">
          {([['where', 'Where'], ['traces', 'Traces'], ['laps', 'Laps and tyres']] as const).map(([id, name]) => (
            <button key={id} type="button" role="tab" aria-selected={tab === id} className={`rp-btn ${tab === id ? 'rp-on' : ''}`} onClick={() => setTab(id)}>{name}</button>
          ))}
        </div>
      )}

      {(!phone || tab === 'where') && (
        <section className="rp-du-why" aria-label="Where it was won">
          <h2 className="rp-label">{c.winner == null ? 'Where time was gained' : c.complete ? 'Where it was won' : 'Where it is being won'}</h2>
          {top.length === 0 && (
            <div className="rp-du-none"><b>{!c.a.hasCar || !c.b.hasCar ? 'No data' : c.zones.length ? 'Too close to call' : 'Too early to say'}</b>
              <p>{!c.a.hasCar || !c.b.hasCar ? 'The corners need speed and pedal data from both cars.' : c.zones.length ? 'No corner stands out on this lap.' : 'No corner is finished yet. Play the race on, or pick an earlier lap.'}</p></div>
          )}
          <ol>
            {top.map((z, i) => (
              <li key={z.fromM} data-on={watch === i} style={{ '--c': colors[z.winner!] } as React.CSSProperties}>
                <div className="rp-du-gain">
                  <span className="rp-du-place"><b>{i + 1}</b>{z.corners.length ? z.label : z.label.replace('the run', 'Run')}</span>
                  <span className="rp-du-by"><Mark side={z.winner!} color={colors[z.winner!]} />{names[z.winner!]} <em className="rp-mono">{gainText(z.gainS)} s</em></span>
                </div>
                <p>{cornerSentence(z, names)}</p>
                <button type="button" className="rp-btn rp-line rp-du-watch" aria-pressed={watch === i} onClick={() => (watch === i ? close() : open(i))}
                  aria-label={watch === i ? 'Stop, and show the whole lap' : `Watch ${z.label} in slow motion`}>
                  <Icon name={watch === i ? 'close' : 'play'} size={16} /><span>{watch === i ? 'Stop' : 'Watch'}</span>
                </button>
              </li>
            ))}
          </ol>
          {c.a.hasCar && c.b.hasCar && c.zones.length > 0 && <p className="rp-du-limit">{limitText(c)}</p>}
        </section>
      )}

      {(!phone || tab === 'traces') && (
        <section className="rp-du-traces" aria-label="Speed, throttle, brake and time gap">
          <Gutter {...{ c, twin, clock, codes, colors, level, size }} />
          {traces}
        </section>
      )}

      <footer className="rp-du-foot">
        <button type="button" className="rp-btn" aria-label={focus ? 'Back to the start of the corner' : 'Back to the line'} onClick={act.restart}><Icon name="loop" /></button>
        <button type="button" className="rp-btn rp-solid rp-play" aria-label={playing ? 'Pause' : 'Play'} onClick={act.toggle}><Icon name={playing ? 'pause' : 'play'} size={24} /></button>
        <Strip {...{ c, twin, clock, colors, focus }} onSeek={act.to} />
        <div className="rp-speeds" role="group" aria-label="Speed">
          {SPEEDS.map((x) => <button key={x} type="button" className={`rp-btn rp-mono ${speed === x ? 'rp-on' : ''}`} aria-label={`${x} times speed`} aria-pressed={speed === x} onClick={() => clock.setSpeed(x)}>{speedName(x)}</button>)}
        </div>
        <button type="button" className="rp-btn rp-line rp-mono rp-speed1" aria-label={`Speed ${speed} times. Press to change.`} onClick={() => clock.setSpeed(SPEEDS[(SPEEDS.indexOf(speed) + 1) % SPEEDS.length])}>{speedName(speed)}</button>
      </footer>
    </>
  )
}

function Key({ names, colors, part, data, brakes }: { names: Names; colors: [string, string]; part: boolean; data: boolean; brakes: boolean }) {
  if (!data) return <p className="rp-du-key"><span><i data-side="pale" />No corner data</span></p>
  return (
    <p className="rp-du-key">
      <span><i style={{ '--c': colors[0] } as React.CSSProperties} data-side="0" />{names[0]} gaining</span>
      <span><i style={{ '--c': colors[1] } as React.CSSProperties} data-side="1" />{names[1]} gaining</span>
      <span><i data-side="pale" />Too close to call</span>
      {brakes && <span><i data-side="brakes" />Starts braking, to within about 20 m</span>}
      {part && <span><i data-side="ahead" />Not reached yet</span>}
    </p>
  )
}

interface ReadProps { c: Comparison; twin: Twin; clock: ReplayClock; codes: [string, string]; colors: [string, string]; level: number }

/** Both laps read at the same point of the track: where your car is. */
function useReading({ c, twin, clock, codes, colors, level }: ReadProps, root: React.RefObject<HTMLElement>) {
  useEffect(() => {
    let last = 0
    const cell = (k: string) => root.current?.querySelector<HTMLElement>(`[data-k="${k}"]`)
    const set = (k: string, text: string) => { const el = cell(k); if (el && el.textContent !== text) el.textContent = text }
    const write = (t: number) => {
      const s = twin.at(0, t)
      const i = Math.min(c.a.s.length - 1, Math.round(s / STEP_M))
      const on = c.a.s[i] <= c.reachedM
      for (const [n, lap] of [c.a, c.b].entries()) {
        const v = on ? readAt(lap, lap.speed, s) : NaN
        set(`speed${n}`, !lap.hasCar ? 'no data' : Number.isNaN(v) ? '–' : String(Math.round(v)))
        const el = cell(`speed${n}`)
        if (el) el.dataset.none = String(!lap.hasCar)
        const th = on ? lap.throttle[i] : NaN
        set(`throttle${n}`, Number.isNaN(th) ? '–' : `${Math.round(th)}%`)
        const b = on ? lap.brake[i] : NaN
        set(`brake${n}`, Number.isNaN(b) ? '–' : b ? 'on' : 'off')
      }
      const g = twin.gapAt(t)
      const near = Math.abs(g) < 0.005 || Number.isNaN(g)
      set('gap', Number.isNaN(g) ? '–' : near ? 'level' : `${codes[g > 0 ? 0 : 1]} +${Math.abs(g).toFixed(2)} s`)
      const gapEl = cell('gap')
      if (gapEl) gapEl.style.color = near ? '' : colors[g > 0 ? 0 : 1]
    }
    write(clock.now())
    return clock.onFrame((t) => {
      const w = performance.now()
      if (w - last < 50) return
      last = w
      write(t)
    })
  }, [c, twin, clock, codes, colors, level, root])
}

function Gutter(p: ReadProps & { size: keyof typeof LANES }) {
  const root = useRef<HTMLDivElement>(null)
  useReading(p, root)
  const l = LANES[p.size]
  const at = laneTops(l)
  const rows = [
    { id: 'speed', name: 'Speed', unit: 'km/h', top: at.speed, h: l.speed }, { id: 'throttle', name: 'Throttle', unit: '', top: at.throttle, h: l.throttle },
    { id: 'brake', name: 'Brake', unit: '', top: at.brake, h: l.brake }, { id: 'gap', name: p.level ? 'Gap here' : 'Time gap', unit: '', top: at.gap, h: l.gap },
  ]
  return (
    <div className="rp-du-gutter" ref={root}>
      {rows.map((r) => (
        <div key={r.id} style={p.size === 'phone' ? undefined : { top: r.top, height: r.h }}>
          <span className="rp-du-lane">{r.name}{r.unit && <small>{r.unit}</small>}</span>
          {r.id === 'gap' ? <b className="rp-mono" data-k="gap" /> : (
            <><b className="rp-mono" data-k={`${r.id}0`} style={{ color: p.colors[0] }} /><b className="rp-mono" data-k={`${r.id}1`} style={{ color: p.colors[1] }} /></>
          )}
        </div>
      ))}
    </div>
  )
}

function Readout(p: ReadProps) {
  const root = useRef<HTMLParagraphElement>(null)
  useReading(p, root)
  return (
    <p className="rp-du-readout" ref={root}>
      <span style={{ color: p.colors[0] }}><b className="rp-mono" data-k="speed0" /></span>
      <b className="rp-mono" data-k="gap" />
      <span style={{ color: p.colors[1] }}><b className="rp-mono" data-k="speed1" /></span>
      <small>km/h at the same point</small>
    </p>
  )
}

/** The painted road, unrolled: also the scrub bar. */
function Strip({ c, twin, clock, colors, focus, onSeek }: { c: Comparison; twin: Twin; clock: ReplayClock; colors: [string, string]; focus: { from: number; to: number } | null; onSeek: (s: number) => void }) {
  const box = useRef<HTMLDivElement>(null)
  const head = useRef<HTMLDivElement>(null)
  const L = c.a.s[c.a.s.length - 1]
  // The same colours as the road, as one picture: separate blocks would show seams.
  const road = useMemo(() => {
    const color = roadColor(c, colors)
    const n = 160
    return `linear-gradient(90deg, ${Array.from({ length: n }, (_, i) => `${color((i / n) * L)} ${((i / n) * 100).toFixed(2)}% ${(((i + 1) / n) * 100).toFixed(2)}%`).join(', ')})`
  }, [c, colors, L])
  const rungs = useMemo(() => rivalRuns(c), [c])
  useEffect(() => {
    const paint = (t: number) => {
      const s = twin.at(0, t)
      if (head.current) head.current.style.left = `${(s / L) * 100}%`
      box.current?.setAttribute('aria-valuenow', String(Math.round(s)))
      box.current?.setAttribute('aria-valuetext', `${Math.round(s)} metres into the lap`)
    }
    paint(clock.now())
    return clock.onFrame(paint)
  }, [twin, clock, L])
  const drag = useRef(false)
  const seek = (e: React.PointerEvent) => { const r = box.current!.getBoundingClientRect(); onSeek(Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) * L) }
  return (
    <div ref={box} className="rp-du-strip" role="slider" tabIndex={0} aria-label="Lap" aria-valuemin={0} aria-valuemax={Math.round(L)} aria-valuenow={0}
      onPointerDown={(e) => { drag.current = true; e.currentTarget.setPointerCapture(e.pointerId); seek(e) }}
      onPointerMove={(e) => { if (drag.current) seek(e) }} onPointerUp={() => { drag.current = false }} onPointerCancel={() => { drag.current = false }}>
      <div className="rp-du-bar" style={{ background: road }}>
        {rungs.map(([from, to]) => <i key={from} style={{ left: `${(from / L) * 100}%`, width: `${((to - from) / L) * 100}%` }} />)}
      </div>
      {focus && <div className="rp-du-window" style={{ left: `${(focus.from / L) * 100}%`, width: `${((focus.to - focus.from) / L) * 100}%` }} />}
      <div className="rp-du-playhead" ref={head} />
    </div>
  )
}
