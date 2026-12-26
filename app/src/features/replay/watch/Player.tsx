// The full-screen player: lays out the stage, tower, instruments and story, and owns every viewer action.
import { Component, lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { createClock } from '../core/clock'
import { mergeNotes } from '../core/content'
import type { Engine } from '../core/engine'
import { accent as toAccent, fmtClock, inkOn, mix, STATUS_GLOSS, STATUS_LABEL, surname } from '../core/format'
import { startOf, type StartWords } from '../core/start'
import type { CameraView, DriverInfo, Moment, RaceNotes, ReplayClock } from '../core/types'
import { PLAYER, useDuel } from '../duel/useDuel'
import { Hud } from './Hud'
import { Icon, SkipIcon } from './icons'
import { createLive, useLive, useMedia, type LiveStore, type Snapshot } from './live'
import { leadIn, momentsFor, nextStop, previousStop } from './moments'
import { HelpPanel, Hints, Panel, SyncPanel } from './Panels'
import { CaptionText, Countdown, JourneyCard, JourneyMenu, StoryList, stepPlace, stepWatch } from './Rail'
import { flagWords } from './result'
import { createSync, type SyncState } from './sync'
import { Timeline } from './Timeline'
import { Tower } from './Tower'
import { brakeColor, COAST, TrackMap, type MapCar } from './TrackMap'
import { useJourney } from './useJourney'

const OnboardView = lazy(() => import('../onboard/OnboardView'))
const Duel = lazy(() => import('../duel/Duel'))

// Dev-only authoring tool. The glob is empty until the file exists, and the whole branch drops out of a production build.
interface StudioProps {
  engine: Engine
  clock: ReplayClock
  driver: string
  view: CameraView
  onSeek: (t: number) => void
  onDriver: (code: string) => void
  onView: (v: CameraView) => void
  onNotes?: (notes: RaceNotes) => void
}
const studioFile = import.meta.env.DEV ? import.meta.glob<{ default: React.ComponentType<StudioProps> }>('../studio/StudioPanel.tsx') : {}
const loadStudio = import.meta.env.DEV ? studioFile['../studio/StudioPanel.tsx'] : undefined
const StudioPanel = loadStudio ? lazy(loadStudio) : null

/** Why there is no 3D view. Only a lost one can be asked for again: a file that failed to load stays failed until the page reloads. */
const NO_3D = {
  device: 'The 3D view does not work on this device, so you have the map.',
  load: 'The 3D view did not load, so you have the map. Reload the page to try again.',
  lost: 'The 3D view stopped, so you have the map. Pick a camera to bring it back.',
}
type View3D = Exclude<CameraView, 'map'>
type No3d = keyof typeof NO_3D | null
const VIEWS: { id: CameraView; name: string }[] = [
  { id: 'onboard', name: 'Onboard' }, { id: 'chase', name: 'Chase' }, { id: 'heli', name: 'Helicopter' }, { id: 'map', name: 'Map' },
]
const SPEEDS = [1, 2, 5, 10, 30]
const why3d = (e: unknown): keyof typeof NO_3D => ({ 'webgl-unavailable': 'device', 'webgl-lost': 'lost' } as const)[(e as { kind?: string }).kind as 'webgl-lost'] ?? 'load'
const LAST_KEY = 'rp-last'
const FOLLOW_KEY = 'rp-follow'
/** A fresh visit opens this long before the start. */
const PRE_START_S = 5
/** It waits for the 3D view to be drawn, but no longer than this. */
const READY_MS = 4000
/** How long the note about a missing driver stays. */
const ABSENT_MS = 12_000

const store = (key: string, value: unknown) => { try { localStorage.setItem(key, JSON.stringify(value)) } catch { /* storage is optional */ } }

/** Tells when what it stands beside is on the page. */
function Shown({ onShow }: { onShow: () => void }) {
  useEffect(() => onShow(), [onShow])
  return null
}

/** The 3D view may fail (no WebGL, lost context): the map takes over. */
class Guard extends Component<{ onError?: (e: unknown) => void; fallback?: ReactNode; children: ReactNode }, { broken: boolean }> {
  state = { broken: false }
  static getDerivedStateFromError() { return { broken: true } }
  componentDidCatch(e: unknown) { this.props.onError?.(e) }
  render() { return this.state.broken ? this.props.fallback : this.props.children }
}

/** Seconds since this car turned into the pit lane. */
function PitTimer({ clock, from }: { clock: ReplayClock; from: number }) {
  const ref = useRef<HTMLSpanElement>(null)
  useEffect(() => {
    const write = (t: number) => { if (ref.current) ref.current.textContent = Math.max(0, t - from).toFixed(1) }
    write(clock.now())
    return clock.onFrame(write)
  }, [clock, from])
  return <span ref={ref} className="rp-mono" />
}

function RaceTime({ clock }: { clock: ReplayClock }) {
  const ref = useRef<HTMLSpanElement>(null)
  useEffect(() => {
    const write = (t: number) => {
      const text = fmtClock(t)
      if (ref.current && ref.current.textContent !== text) ref.current.textContent = text
    }
    write(clock.now())
    return clock.onFrame(write)
  }, [clock])
  return <span ref={ref} className="rp-mono rp-time" title="Time since the race started" />
}

/** Drafts change with every key pressed in Studio. Only finished work is worth a redraw. */
const sameForViewers = (race: Engine['race'], a: RaceNotes | null, b: RaceNotes) => {
  const seen = (n: RaceNotes | null) => { const m = mergeNotes(race, n); return JSON.stringify([m.moments, m.journeys]) }
  return seen(a) === seen(b)
}

/** One line at the top of the stage: what matters most right now. */
function Banner({ snap, engine, clock, info, onSkip }: { snap: Snapshot; engine: Engine; clock: ReplayClock; info: DriverInfo; onSkip: () => void }) {
  const t = clock.now()
  const name = surname(info.name)
  const pit = snap.me?.inPit && snap.status !== 'red' && snap.phase === 'race' ? engine.race.pits.find((p) => p.d === info.code && t >= p.tIn - 2 && t <= (p.tOut ?? Infinity) + 2) : null
  if (snap.phase === 'grid') {
    return (
      <div className="rp-banner rp-count-in">
        <b className="rp-display">{startOf(engine.race).countdown} <Countdown clock={clock} /></b>
        <button type="button" className="rp-btn" onClick={onSkip} aria-label="Skip to the start">Skip<Icon name="next" size={16} /></button>
      </div>
    )
  }
  if (!info.hasTelemetry) return <div className="rp-banner" data-tone="quiet"><b className="rp-display">No data for {name} in this race</b><span>Pick another car to ride with</span></div>
  if (snap.finished && snap.me) {
    const w = flagWords(engine, snap.me, snap.official)
    return (
      <div className="rp-banner rp-flag" key="flag">
        <i aria-hidden="true" />
        <b className="rp-display">{name} <em>{w.verb}</em></b>
        {w.note && <span>{w.note}</span>}
      </div>
    )
  }
  if (snap.me?.retired) return <div className="rp-banner" data-tone="quiet"><b className="rp-display">{name} is out</b><span>Pick another car to ride with</span></div>
  if (snap.status !== 'green' && snap.status !== 'yellow') {
    return <div className="rp-banner" data-tone={snap.status === 'red' ? 'red' : 'amber'} key={snap.status}><b className="rp-display">{STATUS_LABEL[snap.status]}</b><span>{STATUS_GLOSS[snap.status]}</span></div>
  }
  if (pit) return <div className="rp-banner" data-tone="amber" key="pit"><b className="rp-display">In the pit lane</b><span><PitTimer clock={clock} from={pit.tIn} /> s</span></div>
  if (snap.status === 'yellow') return <div className="rp-banner" data-tone="small"><b>{STATUS_LABEL.yellow}</b><span>{STATUS_GLOSS.yellow}</span></div>
  return null
}

export function Player({ engine, notes }: { engine: Engine; notes: RaceNotes | null }) {
  const { race } = engine
  // The engine keeps the race as the data has it. Notes go on top, so changing one leaves playback and loaded cars alone.
  const [doc, setDoc] = useState(notes)
  const merged = useMemo(() => mergeNotes(race, doc), [race, doc])
  const told = useMemo<Engine>(() => ({ ...engine, race: merged }), [engine, merged])
  const onNotes = useCallback((next: RaceNotes) => setDoc((now) => (sameForViewers(race, now, next) ? now : next)), [race])
  const [params, setParams] = useSearchParams()
  const infos = useMemo(() => new Map(race.drivers.map((d) => [d.code, d])), [race])
  const pole = useMemo(() => [...race.drivers].sort((a, b) => (a.grid || 99) - (b.grid || 99))[0].code, [race])
  const [first] = useState(() => {
    const t = params.get('t')
    const n = t == null || t === '' ? NaN : Number(t)
    const d = params.get('driver')?.toUpperCase()
    const view = VIEWS.find((x) => x.id === params.get('view'))?.id
    return { t: Number.isFinite(n) ? n : null, driver: d && infos.has(d) ? d : pole, absent: d && !infos.has(d) && /^[A-Z]{3}$/.test(d) ? d : null, view: view ?? ('onboard' as CameraView), journey: params.get('journey'), sync: params.get('sync') === '1' }
  })
  const [driver, setDriver] = useState(first.driver)
  const [view, setViewState] = useState<CameraView>(first.view)
  const [cam, setCam] = useState<View3D>(first.view === 'map' ? 'onboard' : first.view)
  const [no3d, setNo3d] = useState<No3d>(null)
  const [panel, setPanel] = useState<'sync' | 'help' | 'journeys' | null>(first.sync ? 'sync' : null)
  const [sheet, setSheet] = useState<'tower' | 'story' | null>(null)
  const [trail, setTrail] = useState<'plain' | 'pedals'>('plain')
  const [syncState, setSyncState] = useState<SyncState>('off')
  const [follow, setFollowState] = useState(() => { try { return sessionStorage.getItem(FOLLOW_KEY) === '1' } catch { return false } })
  const setFollow = useCallback((on: boolean) => {
    setFollowState(on)
    try { sessionStorage.setItem(FOLLOW_KEY, on ? '1' : '0') } catch { /* forgotten on reload */ }
  }, [])
  const [absent, setAbsent] = useState(first.absent)
  useEffect(() => {
    if (!absent) return
    const id = window.setTimeout(() => setAbsent(null), ABSENT_MS)
    return () => window.clearTimeout(id)
  }, [absent])
  const phone = useMedia('(max-width: 760px)')

  const info = infos.get(driver)!
  const accent = useMemo(() => toAccent(info.color), [info])
  const moments = useMemo(() => momentsFor(engine, merged.moments, driver), [engine, merged, driver])

  // Clock, live store and sync live as long as the player.
  const [clock] = useState(() => createClock({ tStart: race.tStart, tEnd: race.tEnd, t: first.t ?? Math.max(race.tStart, -PRE_START_S) }))
  const [sync, setSync] = useState<ReturnType<typeof createSync> | null>(null)
  const [live, setLive] = useState<LiveStore | null>(null)
  useEffect(() => {
    const s = createSync(clock, setSyncState)
    setSync(s)
    return () => { s.dispose(); clock.pause() }
  }, [clock])
  useEffect(() => {
    const l = createLive(engine, clock, moments, driver)
    setLive(l)
    return () => l.dispose()
  }, [engine, clock, moments, driver])

  const setView = useCallback((v: CameraView) => {
    setViewState(v)
    if (v !== 'map') setCam(v)
  }, [])

  // ---- address bar and "continue watching": written on pause, seek and choice, never per frame
  const latest = useRef({ driver, view })
  useEffect(() => { latest.current = { driver, view } })
  const journeyId = useRef<string | null>(first.journey)
  const keepPlace = useCallback((t: number) => {
    const { driver } = latest.current
    // Never bring anyone back to a car there is nothing to see of.
    if (t > 5 && infos.get(driver)?.hasTelemetry) store(LAST_KEY, { raceId: race.raceId, driver, t, lap: engine.raceLapAt(t), savedAt: Date.now() })
  }, [engine, race, infos])
  const save = useCallback(() => {
    const { driver, view } = latest.current
    const t = Math.round(clock.now() * 10) / 10
    setParams((p) => {
      const q = new URLSearchParams(p)
      q.set('driver', driver)
      q.set('view', view)
      q.set('t', String(t))
      journeyId.current ? q.set('journey', journeyId.current) : q.delete('journey')
      q.delete('sync')
      return q
    }, { replace: true })
    keepPlace(t)
  }, [clock, keepPlace, setParams])
  const saveTimer = useRef(0)
  const saveSoon = useCallback(() => {
    window.clearTimeout(saveTimer.current)
    saveTimer.current = window.setTimeout(save, 350)
  }, [save])
  useEffect(() => {
    let was = clock.playing()
    const off = clock.onChange(() => {
      const p = clock.playing()
      // A pause, a seek or a new speed. Pressing play writes nothing.
      if (!p || was) saveSoon()
      was = p
    })
    const bye = () => keepPlace(clock.now())
    window.addEventListener('pagehide', bye)
    return () => { off(); bye(); window.clearTimeout(saveTimer.current); window.removeEventListener('pagehide', bye) }
  }, [clock, keepPlace, saveSoon])
  const written = useRef(`${driver} ${view}`)
  useEffect(() => {
    if (written.current === `${driver} ${view}`) return
    written.current = `${driver} ${view}`
    saveSoon()
  }, [driver, view, saveSoon])

  // ---- journeys
  const api = useJourney({
    clock, journeys: merged.journeys, initial: first.journey, initialT: first.t,
    onStep: useCallback((d: string, v: CameraView) => { if (infos.has(d)) setDriver(d); setView(no3d ? 'map' : v) }, [infos, setView, no3d]),
    onStart: useCallback(() => sync?.leave(), [sync]),
  })
  const jid = api.state?.id ?? null
  useEffect(() => { journeyId.current = jid }, [jid])

  // Fresh visits start rolling by themselves, once there is something to see; a link to a moment waits for play.
  const fresh = first.t == null && !api.state && !first.sync
  const [opening, setOpening] = useState(fresh)
  const [ready, setReady] = useState(first.view === 'map')
  const onReady = useCallback(() => setReady(true), [])
  useEffect(() => {
    if (!opening) return
    if (ready) {
      const id = requestAnimationFrame(() => { setOpening(false); clock.play() })
      return () => cancelAnimationFrame(id)
    }
    const id = window.setTimeout(onReady, READY_MS)
    // The viewer pressed something first: leave it to them.
    const off = clock.onChange(() => setOpening(false))
    return () => { window.clearTimeout(id); off() }
  }, [clock, opening, ready, onReady])

  const duel = useDuel(engine, clock, driver, view, sync)

  // ---- viewer actions
  const { onUserSeek } = api
  const seek = useCallback((t: number) => { sync?.leave(); onUserSeek(t); clock.seek(t) }, [clock, sync, onUserSeek])
  const act = useMemo(() => {
    const lineTime = (lap: number) => (lap <= 1 ? 0 : (engine.timeAt(latest.current.driver, lap - 1) ?? engine.lapStarts[lap - 1]))
    return {
      toggle: () => (clock.playing() ? clock.pause() : clock.play()),
      skip: (d: number) => seek(clock.now() + d),
      lap(d: 1 | -1) {
        const t = clock.now()
        const lap = engine.lapAt(latest.current.driver, t)
        if (d === 1) seek(lap >= race.totalLaps ? (engine.finishT(latest.current.driver) ?? t) : t < 0 ? 0 : lineTime(lap + 1))
        else seek(t <= 0 ? race.tStart : t - lineTime(lap) > 3 ? lineTime(lap) : lap === 1 ? Math.max(race.tStart, -PRE_START_S) : lineTime(lap - 1))
      },
      moment(d: 1 | -1) {
        const t = clock.now()
        const to = d === 1 ? nextStop(moments, t, race.tStart) : (previousStop(moments, t, race.tStart) ?? Math.max(race.tStart, -PRE_START_S))
        if (to != null && (d === 1 || to < t)) seek(to)
      },
      speed(x: number) { if (x !== 1) sync?.leave(); clock.setSpeed(x) },
      full: () => void (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen?.())?.catch(() => {}),
    }
  }, [clock, engine, race, moments, seek, sync])

  const choose = useCallback((code: string) => { setDriver(code); setSheet(null) }, [])

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement
      if (e.metaKey || e.ctrlKey || e.altKey || el.closest?.('input, textarea, select, [contenteditable]')) return
      const near = (d: 1 | -1) => {
        const rows = live?.get().rows ?? []
        const next = rows[rows.findIndex((r) => r.code === latest.current.driver) + d]
        if (next) setDriver(next.code)
      }
      const keys: Record<string, () => void> = {
        ' ': act.toggle,
        ArrowLeft: () => (e.shiftKey ? act.lap(-1) : act.skip(-5)),
        ArrowRight: () => (e.shiftKey ? act.lap(1) : act.skip(5)),
        ArrowUp: () => near(-1), ArrowDown: () => near(1),
        1: () => setView('onboard'), 2: () => setView('chase'), 3: () => setView('heli'), 4: () => setView('map'),
        n: () => act.moment(1), f: act.full, '?': () => setPanel((p) => (p === 'help' ? null : 'help')),
      }
      const fn = keys[e.key.length === 1 ? e.key.toLowerCase() : e.key]
      if (!fn) return
      // Space on a focused button presses that button.
      if (e.key === ' ' && el.closest?.('button, a')) return
      // An open dialog keeps its keys, and holding a switch down must not flicker it.
      if (e.key !== '?' && el.closest?.('.rp-dialog')) return
      e.preventDefault()
      if (e.repeat && [' ', 'f', '?'].includes(e.key.toLowerCase())) return
      fn()
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [act, live, setView])

  const pressLine = () => {
    const t = clock.now()
    const p = engine.pos(driver, t)?.progress ?? engine.raceLapAt(t) - 1
    sync?.start(engine.timeAt(driver, Math.max(1, Math.round(p))) ?? t)
  }

  const style = { '--drv': accent, '--drv-ink': inkOn(accent) } as React.CSSProperties
  const studioOn = import.meta.env.DEV && StudioPanel != null && params.get('studio') === '1'
  if (!live) return <main className="rp-root rp-watch" style={style} />
  if (duel.active) {
    return (
      <Guard key="duel" fallback={
        <main className="rp-root rp-gate" style={style} role="alert">
          <h1 className="rp-display">Duel did not load</h1>
          <p>Check your connection, then try again. Your place in the race is kept.</p>
          <div className="rp-card-row">
            <button type="button" className="rp-btn rp-solid" onClick={duel.leave}>Back to the race</button>
            <button type="button" className="rp-btn rp-line" onClick={() => window.location.reload()}>Try again</button>
          </div>
        </main>
      }>
        <Suspense fallback={<main className="rp-root rp-watch" style={style} />}><Duel engine={engine} driver={driver} t={clock.now()} onLeave={duel.leave} /></Suspense>
      </Guard>
    )
  }
  return (
    <Stage {...{ engine, told, studioOn, follow, setFollow, absent, onReady, clock, live, driver, info, infos, accent, moments: live.moments, view, cam, no3d, panel, sheet, trail, syncState, phone, style, api, act, seek, choose, setView, setPanel, setSheet, setTrail, setNo3d }}
      onSkip={() => seek(0)} onAbsent={() => setAbsent(null)} onDuel={duel.enter} onSyncLights={() => sync?.start(0)} onSyncLine={pressLine} onNudge={(d) => sync?.nudge(d)} onSyncBack={() => sync?.back()} onSyncStop={() => { sync?.stop(); setPanel(null) }}
      studio={studioOn && StudioPanel ? <Suspense fallback={null}><StudioPanel engine={engine} clock={clock} driver={driver} onSeek={seek} onDriver={choose} onView={setView} view={view} onNotes={onNotes} /></Suspense> : null} />
  )
}

interface StageProps {
  engine: Engine
  /** The engine with the owner's notes in its race, for the words beside the stage. */
  told: Engine
  studioOn: boolean; follow: boolean; setFollow: (on: boolean) => void; absent: string | null; onAbsent: () => void; onReady: () => void; onSkip: () => void
  clock: ReplayClock; live: LiveStore; driver: string; info: Engine['race']['drivers'][number]; infos: Map<string, Engine['race']['drivers'][number]>
  accent: string; moments: Moment[]; view: CameraView; cam: View3D; no3d: No3d; panel: 'sync' | 'help' | 'journeys' | null; sheet: 'tower' | 'story' | null
  trail: 'plain' | 'pedals'; syncState: SyncState; phone: boolean; style: React.CSSProperties
  api: ReturnType<typeof useJourney>
  act: { toggle(): void; skip(d: number): void; lap(d: 1 | -1): void; moment(d: 1 | -1): void; speed(x: number): void; full(): void }
  seek: (t: number) => void; choose: (c: string) => void; setView: (v: CameraView) => void
  setPanel: (p: 'sync' | 'help' | 'journeys' | null) => void; setSheet: (s: 'tower' | 'story' | null) => void
  setTrail: (t: 'plain' | 'pedals') => void; setNo3d: (why: No3d) => void
  onDuel: () => void
  onSyncLights: () => void; onSyncLine: () => void; onNudge: (d: number) => void; onSyncBack: () => void; onSyncStop: () => void
  studio: ReactNode
}

function Stage(p: StageProps) {
  const { engine, told, clock, live, driver, info, infos, accent, moments, api, act, phone } = p
  const { race } = engine
  const { journeys } = told.race
  const start = startOf(race)
  const snap = useLive(live)
  const view = p.no3d ? 'map' : p.view
  const name = surname(info.name)

  // Labels go to you, then the two you race, then by position.
  const cars = useMemo(() => {
    const near = new Set([snap.ahead?.code, snap.behind?.code])
    const list = snap.rows.map((r): MapCar => {
      const color = infos.get(r.code)!.color
      if (r.code === driver) return { code: r.code, color: accent, role: 'me' }
      return near.has(r.code) ? { code: r.code, color: toAccent(color), role: 'near' } : { code: r.code, color: mix(toAccent(color), '#8a97a3', 0.4), role: 'field', dim: r.inPit, quiet: snap.phase === 'grid' }
    })
    const rank = { me: 0, near: 1, field: 2 }
    return list.sort((a, b) => rank[a.role] - rank[b.role])
  }, [snap.rows, snap.ahead, snap.behind, snap.phase, driver, accent, infos])

  // After a red flag, a matched video may have lost its place.
  const restart = useMemo(() => race.status.filter((s) => s.status === 'red').map((s) => s.t1), [race])
  const now = clock.now()
  const afterRed = p.syncState === 'locked' && restart.some((t) => now >= t && now < t + 90)

  const latest = snap.seen ? moments[snap.seen - 1] : null
  const mapOnStage = view === 'map'
  const guided = api.state?.mode === 'on' && api.journey ? api.journey.steps[api.state.step] : null
  const swap = () => p.setView(mapOnStage ? p.cam : 'map')
  const resync = <button type="button" className="rp-btn rp-line rp-away" onClick={() => p.setPanel('sync')}>Restarted. Still in step with your video?</button>
  const story = (
    <>
      {!phone && afterRed && resync}
      <JourneyCard api={api} engine={told} clock={clock} />
      {(!api.state || api.state.mode === 'left') && <StoryList engine={told} clock={clock} live={live} moments={moments} info={info} onMoment={(m) => { p.seek(leadIn(m, race.tStart)); p.setSheet(null) }} max={phone ? 30 : 6} />}
    </>
  )
  const tower = <Tower engine={engine} clock={clock} live={live} driver={driver} onSelect={p.choose} />

  return (
    <main id={PLAYER} tabIndex={-1} className="rp-root rp-watch" style={p.style} data-view={view} data-status={snap.status} onMouseDown={(e) => {
      // A clicked button must not keep the keyboard, or Space would press it again instead of pausing.
      if ((e.target as Element).closest('button') && !document.activeElement?.matches('input, textarea, select')) e.preventDefault()
    }}>
      <h1 className="rp-sr">{race.name} {race.season}, ridden with {info.name}</h1>
      <header className="rp-bar">
        <Link className="rp-btn rp-back" to={`/races/${race.raceId}`} aria-label="Leave the replay"><Icon name="back" /></Link>
        <span className="rp-chip"><span>{race.season}</span></span>
        <span className="rp-race">{race.name}<small>{race.circuit}</small></span>
        <nav className="rp-views" aria-label="Camera">
          {VIEWS.map((v) => (
            <button key={v.id} type="button" className={`rp-btn ${view === v.id ? 'rp-on' : ''}`} aria-pressed={view === v.id} disabled={p.no3d != null && p.no3d !== 'lost' && v.id !== 'map'} onClick={() => { if (v.id !== 'map') p.setNo3d(null); p.setView(v.id) }}>{v.name}</button>
          ))}
        </nav>
        <span className="rp-gapfill" />
        <button type="button" className="rp-btn" aria-label="Duel: compare laps" title="Compare this lap with a rival’s" disabled={snap.phase === 'grid'} onClick={p.onDuel}><Icon name="duel" /><span className="rp-wide">Duel</span></button>
        {journeys.length > 0 && <button type="button" aria-label="Journeys" className={`rp-btn ${p.panel === 'journeys' ? 'rp-on' : ''}`} onClick={() => p.setPanel(p.panel === 'journeys' ? null : 'journeys')}><Icon name="route" /><span className="rp-wide">Journeys</span></button>}
        {!phone && p.syncState === 'away' && <button type="button" className="rp-btn rp-solid" onClick={p.onSyncBack}>Back to my video</button>}
        <button type="button" aria-label="Match video" className={`rp-btn rp-syncbtn ${p.syncState !== 'off' ? 'rp-on' : ''}`} data-state={p.syncState} onClick={() => p.setPanel(p.panel === 'sync' ? null : 'sync')}>
          <Icon name="sync" />{p.syncState !== 'away' && <span className="rp-wide">{p.syncState === 'locked' ? 'In step' : 'Match video'}</span>}
        </button>
        <button type="button" className="rp-btn" aria-label="Help" onClick={() => p.setPanel(p.panel === 'help' ? null : 'help')}><Icon name="help" /></button>
        <button type="button" className="rp-btn rp-fullbtn" aria-label="Full screen" onClick={act.full}><Icon name="full" /></button>
      </header>

      {!phone && (
        <aside className="rp-side">
          <LapCount snap={snap} total={race.scheduledLaps} start={start} />
          {tower}
        </aside>
      )}

      <section className="rp-stage" aria-label="Stage">
        {!p.no3d && (!phone || !mapOnStage) && (
          <div className="rp-3d" data-place={mapOnStage ? 'inset' : 'stage'}>
            <Guard onError={(e) => { p.setNo3d(why3d(e)); p.onReady() }}>
              <Suspense fallback={<p className="rp-3dload rp-label">Building the track</p>}>
                <OnboardView engine={engine} clock={clock} driver={driver} view={p.cam} onSelectDriver={p.choose} />
                <Shown onShow={p.onReady} />
              </Suspense>
            </Guard>
          </div>
        )}
        <div className="rp-mapbox" data-place={mapOnStage ? 'stage' : 'inset'}>
          <TrackMap engine={engine} clock={clock} cars={cars} accent={accent} mini={!mapOnStage} trail={mapOnStage ? p.trail : 'plain'} showPitLane={snap.me?.inPit} lineup={start.kind === 'lights' ? 'grid' : 'queue'} follow={mapOnStage && p.follow} onSelect={p.choose} />
        </div>
        {!p.no3d && (!phone || !mapOnStage) && (
          <button type="button" className="rp-inset" onClick={swap} aria-label={mapOnStage ? 'Put the 3D view on the stage' : 'Put the map on the stage'}>
            <span className="rp-label"><Icon name="swap" size={14} />{mapOnStage ? VIEWS.find((v) => v.id === p.cam)!.name : 'Map'}</span>
          </button>
        )}
        {phone && <LapCount snap={snap} total={race.scheduledLaps} start={start} />}
        <div className="rp-banners">
          <Banner snap={snap} engine={engine} clock={clock} info={info} onSkip={p.onSkip} />
          {p.absent && <div className="rp-absent" role="status"><span>No data for {p.absent} in this race. {phone ? 'Riding' : 'You are riding'} with {name}.</span><button type="button" className="rp-btn" aria-label="Dismiss" onClick={p.onAbsent}><Icon name="close" size={16} /></button></div>}
        </div>
        {mapOnStage && snap.phase === 'grid' && <p className="rp-drawn">Left and right places are drawn, not measured.</p>}
        {mapOnStage && snap.phase !== 'grid' && (
          <div className="rp-trailkey">
            <button type="button" className="rp-btn" aria-label="Follow my driver" aria-pressed={p.follow} onClick={() => p.setFollow(!p.follow)} title="Zoom in and stay with your car. Above 5× the map shows the whole track.">
              <span className="rp-tick" data-on={p.follow} />{phone ? 'Follow' : 'Follow my driver'}
            </button>
            <button type="button" className="rp-btn" aria-pressed={p.trail === 'pedals'} onClick={() => p.setTrail(p.trail === 'pedals' ? 'plain' : 'pedals')}>
              <span className="rp-tick" data-on={p.trail === 'pedals'} />{phone ? 'Pedals' : 'Show pedals on track'}
            </button>
            {p.trail === 'pedals' && <span className="rp-key"><i style={{ background: accent }} />Throttle<i style={{ background: brakeColor(accent) }} />Brake<i style={{ background: COAST }} />Neither</span>}
          </div>
        )}
        {p.no3d && <p className="rp-no3d">{NO_3D[p.no3d]}</p>}
        {!phone && <div className="rp-rail">{story}</div>}
        {phone && (p.syncState === 'away' ? <button type="button" className="rp-btn rp-solid rp-away" onClick={p.onSyncBack}>Back to my video</button> : afterRed && resync)}
        {api.cut && (
          <div className="rp-cut" key={api.cut.key} aria-hidden="true"><div><b className="rp-display">{stepPlace(told, api.cut.step)}</b><span>{stepWatch(told, api.cut.step)}</span></div></div>
        )}
      </section>

      <Hud engine={engine} clock={clock} live={live} info={info} accent={accent} infos={infos} onSelect={p.choose} />

      <footer className="rp-foot">
        <Timeline engine={engine} clock={clock} live={live} driver={driver} moments={moments} onSeek={p.seek} />
        <div className="rp-transport">
          <div className="rp-tgroup">
            <button type="button" className="rp-btn" aria-label="Previous lap" title="Previous lap" onClick={() => act.lap(-1)}><Icon name="lapPrev" /></button>
            <button type="button" className="rp-btn" aria-label="Back 10 seconds" onClick={() => act.skip(-10)}><SkipIcon dir={-1} /></button>
            <button type="button" className="rp-btn rp-solid rp-play" aria-label={snap.playing ? 'Pause' : 'Play'} onClick={act.toggle}><Icon name={snap.playing ? 'pause' : 'play'} size={24} /></button>
            <button type="button" className="rp-btn" aria-label="Forward 10 seconds" onClick={() => act.skip(10)}><SkipIcon dir={1} /></button>
            <button type="button" className="rp-btn" aria-label="Next lap" title="Next lap" onClick={() => act.lap(1)}><Icon name="lapNext" /></button>
          </div>
          <RaceTime clock={clock} />
          <div className="rp-tgroup rp-momentnav">
            <button type="button" className="rp-btn rp-line" onClick={() => act.moment(-1)} aria-label="Previous moment"><Icon name="back" size={16} /></button>
            <button type="button" className="rp-btn rp-line" onClick={() => act.moment(1)}>Next moment<Icon name="next" size={16} /></button>
          </div>
          <div className="rp-speeds" role="group" aria-label="Speed">
            {SPEEDS.map((s) => <button key={s} type="button" className={`rp-btn rp-mono ${snap.speed === s ? 'rp-on' : ''}`} aria-pressed={snap.speed === s} onClick={() => act.speed(s)}>{s}×</button>)}
          </div>
          {phone && (
            <button type="button" className="rp-btn rp-line rp-mono rp-speed1" aria-label={`Speed ${snap.speed} times. Press to change.`} onClick={() => act.speed(SPEEDS[(SPEEDS.indexOf(snap.speed) + 1) % SPEEDS.length])}>{snap.speed}×</button>
          )}
        </div>
        {phone && (
          <nav className="rp-tabs" aria-label="More">
            <button type="button" className="rp-btn" onClick={() => p.setSheet('tower')}><Icon name="tower" />Order</button>
            <button type="button" className="rp-btn" onClick={() => p.setSheet('story')}><Icon name="story" /><span className="rp-tabtext">{guided ? <CaptionText engine={told} clock={clock} step={guided} /> : latest ? latest.title : 'Story'}</span></button>
          </nav>
        )}
      </footer>

      {phone && p.sheet && (
        <Panel className="rp-sheet" title={p.sheet === 'tower' ? 'Pick your car' : guided ? 'Journey' : 'The story so far'} onClose={() => p.setSheet(null)}>
          {p.sheet === 'tower' ? tower : <div className="rp-sheet-story">{story}</div>}
        </Panel>
      )}
      {p.panel === 'journeys' && (
        <Panel title="Journeys" className="rp-journeys" onClose={() => p.setPanel(null)}>
          <p>A guided route through the race. It jumps from one moment to the next. Leave whenever you like.</p>
          <JourneyMenu journeys={journeys} active={api.state?.id ?? null} onStart={(id) => { p.setPanel(null); p.setSheet(null); api.start(id) }} />
        </Panel>
      )}
      {p.panel === 'sync' && (
        <SyncPanel state={p.syncState} start={start} driverName={name} afterRed={afterRed} onLights={p.onSyncLights} onLine={p.onSyncLine} onNudge={p.onNudge} onBack={p.onSyncBack} onStop={p.onSyncStop} onClose={() => p.setPanel(null)} />
      )}
      {p.panel === 'help' && <HelpPanel race={race} studio={p.studioOn} onClose={() => p.setPanel(null)} />}
      {!p.panel && !p.sheet && !api.state && <Hints />}
      {p.studio}
      <div className="rp-sr" aria-live="polite">{latest && !api.state ? latest.title : ''}</div>
    </main>
  )
}

function LapCount({ snap, total, start }: { snap: Snapshot; total: number; start: StartWords }) {
  return (
    <div className="rp-lapcount rp-display" aria-label={snap.phase === 'grid' ? start.waiting : `Lap ${snap.lap} of ${total}`}>
      {snap.phase === 'grid' ? <>{start.place.toUpperCase()}</> : <>LAP {snap.lap}<small>/{total}</small></>}
    </div>
  )
}
