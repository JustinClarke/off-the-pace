// On the track: puts the car, the picture, the sound and the lap flow together, and draws the menus over them.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { accent, fmtLapTime, inkOn, surname } from '../../replay/core/format'
import { createAudio } from '../audio'
import { LapBook } from '../core/book'
import type { Attempt, PracticeCorner } from '../core/practice'
import type { Reference } from '../core/reference'
import { headlines, reviewLap, zonesOf, type ZoneResult } from '../core/review'
import { assistsKey, type ChaseMode, type Settings } from '../core/store'
import { medalWon, nextTarget, targetsOf, type Medal, type Targets } from '../core/targets'
import type { Trace } from '../core/trace'
import type { Assists, CoachLevel, CornerNote, DriveCamera, InputSource, LoadedTrack } from '../core/types'
import { createCar } from '../physics'
import { createView } from '../view'
import { ChaseChoices, DriverList, SELF_COLOR } from './Chase'
import { CoachWriter } from './CoachHud'
import { coachFor, cornersFor } from './coachFor'
import { planRows } from './coaching'
import { Corners, stretchPath } from './Corners'
import { aidsText, AidsFields, CoachFields, PresetField, SettingsFields } from './Fields'
import { deltaText, Hud, HudWriter, MomentCard } from './Hud'
import { miniMap } from './map'
import { Offer, onStretch, poor, withOffer } from './offer'
import { Progress } from './Progress'
import { Session, type PauseWhy, type Phase } from './session'
import { MedalTag, TargetLine } from './Targets'
import { Tester, useTester } from './Tester'
import { Trouble } from './Trouble'
import { useDevice, useMenu } from './useMenu'
import { attemptWords, buttonFor, fairDriver, gapText, improvement, momentOf, tryTime, WHY, whoText, type Done } from './words'

const ME_COLOR = '#e8edf2'
/** This many laps in a row spoiled by leaving the road, and brake help is worth a mention. */
const OFFS = 3

export interface Driver { code: string; name: string; color: string; lap: number; trace: Trace }

interface Props {
  track: LoadedTrack
  input: InputSource
  start: Reference
  mode: ChaseMode
  driver: Driver | null
  /** Chosen on the start screen: straight into practice of this one. */
  corner: string | null
  loadDriver: (code: string) => Promise<Driver>
  onChase: (mode: ChaseMode, driver: string | null) => void
  assists: Assists
  settings: Settings
  onSettings: (s: Settings) => void
  onAssists: (a: Assists) => void
  onLeave: () => void
  /** Start afresh, with the corner being practised and the driver last picked. */
  onRetry: (corner: string | null, driver: Driver | null) => void
}

/** After the frame that asked for it: crossing the line must not cost a frame. */
const later = (fn: () => void) => { if ('requestIdleCallback' in window) requestIdleCallback(fn, { timeout: 400 }); else setTimeout(fn, 30) }
/** The words about a whole lap stay up this long. */
const MOMENT_MS = 4200
/** And the panel about it this long. */
const RESULT_MS = 11000
/** Off the road this far past a corner, metres, it was that corner's doing. */
const OFF_NEAR_M = 300
const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches
const PAUSED: Record<PauseWhy, [string, string]> = {
  player: ['Paused', ''],
  away: ['Paused', 'You left the window.'],
  pad: ['Controller lost', 'Plug it back in, or carry on with the keyboard.'],
  graphics: ['The picture stopped', 'The browser took the graphics card away.'],
}

export default function Run({ track, input, start, mode, driver: firstDriver, corner: firstCorner, loadDriver, onChase, assists, settings, onSettings, onAssists, onLeave, onRetry }: Props) {
  const { file, model } = track
  const host = useRef<HTMLDivElement>(null)
  const hudRoot = useRef<HTMLDivElement>(null)
  const session = useRef<Session | null>(null)
  const parts = useRef<{ setVolume(v: number): void; setGuide(on: boolean): void; setCoach(l: CoachLevel, sound: boolean): void; setAssists(a: Assists): void; chase(mode: ChaseMode, d: Driver | null): void } | null>(null)
  const [phase, setPhase] = useState<{ p: Phase; why: PauseWhy | null; count: number }>({ p: 'wait', why: null, count: 0 })
  const [failed, setFailed] = useState(false)
  const [done, setDone] = useState<Done | null>(null)
  const [toast, setToast] = useState(false)
  const [moment, setMoment] = useState(false)
  const [offs, setOffs] = useState(0)
  const [tip, setTip] = useState(false)
  /** The corner being practised; null on full laps. */
  const [practice, setPractice] = useState<PracticeCorner | null>(null)
  const [tried, setTried] = useState<Attempt | null>(null)
  const device = useDevice(input)
  const [driver, setDriver] = useState(firstDriver)
  const [book, setBook] = useState(() => new LapBook(file.raceId, assists, model.length))
  /** Is there a lap to chase yet? */
  const [chasing, setChasing] = useState(false)
  const [fetching, setFetching] = useState<string | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const [mute, setMute] = useState(false)
  const [changed, setChanged] = useState(false)
  const map = useMemo(() => miniMap(model, file.track.rotationDeg, 220, 160), [model, file])
  const zones = useMemo(() => zonesOf(file.track), [file])
  const targets = useMemo(() => targetsOf(coachFor(track).plan), [track])
  const stretch = useMemo(() => practice && stretchPath(track, map, practice), [practice, track, map])
  // The frame loop outlives renders, so it reads the latest choices from here.
  const live = useRef({ assists, settings, onSettings, mode, driver, book })
  useEffect(() => { live.current = { assists, settings, onSettings, mode, driver, book } })

  useEffect(() => {
    const box = host.current!
    const audio = createAudio()
    const physics = createCar(track, live.current.assists)
    let view: ReturnType<typeof createView>
    try {
      view = createView(box, track, { color: ME_COLOR, number: 0, code: 'YOU', ghostKind: live.current.mode === 'driver' ? 'driver' : 'self', ghostColor: live.current.driver?.color ?? SELF_COLOR, calm: calm(), camera: live.current.settings.camera })
    } catch (e) {
      console.error(e)
      audio.dispose()
      setFailed(true)
      return
    }
    const hud = new HudWriter(hudRoot.current!, map)
    const said = new CoachWriter(hudRoot.current!)
    said.setLevel(live.current.settings.coach)
    let notes: CornerNote[] = []
    let lastNotes: CornerNote[] = []
    let laps = 0
    let spoiled = 0
    let told = false
    let hide = 0
    let hideMoment = 0
    let hideTip = 0
    let who = live.current.driver
    const offer = new Offer()
    // The picture and the words follow whatever the session is chasing.
    const show = () => {
      const m = s.mode
      // In practice the ghost is always your own best attempt.
      const self = s.practice != null || m !== 'driver'
      view.setGhostKind(self ? 'self' : 'driver')
      view.setGhostColor(self ? SELF_COLOR : who!.color)
      hud.chasing(s.chased ? `to ${m === 'driver' ? who!.code : whoText(m, undefined)}` : null)
      hud.best(s.book.bestS)
      setChasing(s.chased != null)
    }
    let dead = false
    let built = false
    const hands = withOffer(input, () => {
      if (s.phase !== 'run') return false
      offer.pressed()
      const c = s.practice ? null : offer.corner
      if (c) s.practise(c)
      return c != null
    })
    /** After a poor corner, unless the lap still counts and is ahead: nobody wants to leave that one. */
    const suggest = (at: number, within: number) => {
      const c = s.lastDriven()
      if (!c || s.practice || (s.timer.valid && s.frameInfo.delta < 0) || !onStretch(c, at, model.length) || (s.car.s - c.turnIn + model.length) % model.length > within) return
      offer.again(c, performance.now() / 1000)
    }

    const s = new Session({
      track, physics, input: hands, audio, view, camera: live.current.settings.camera,
      start, book: live.current.book, chase: live.current.mode, driver: who?.trace ?? null,
      coach: coachFor(track), coachLevel: live.current.settings.coach, coachSound: live.current.settings.coachSound,
      on: {
        phase(p, why, count) {
          setPhase({ p, why, count })
          // Three red lamps on the gantry, one a count, and out when the car is yours.
          view.setStartLights(p === 'count' ? 4 - count : 0)
          // The pause menu has the whole story: nothing old hangs about after it.
          if (p === 'paused') { setToast(false); setMoment(false); said.clear(); offer.clear() }
          if (p === 'run' || p === 'count') audio.start().catch(() => {})
        },
        sector(i, t, d, own) {
          if (i === 0) hud.clearSectors(1)
          hud.sector(i, t, d, own)
        },
        invalid(why) {
          // Practice is for going too far now and then.
          if (why === 'cut' || s.practice) return
          if (why === 'off') suggest(s.car.s, OFF_NEAR_M)
          setOffs(++spoiled)
          if (spoiled < OFFS || told || live.current.assists.brakeHelp) return
          told = true
          setTip(true)
          hideTip = window.setTimeout(() => setTip(false), 12000)
        },
        chasing() { if (built) show() },
        lapStart() { notes = []; offer.newLap() },
        note(n, lap) {
          said.offer(n)
          if (lap) (lap === 'this' ? notes : lastNotes).push(n)
          if (lap === 'this' && poor(n)) suggest(n.corner.apex, Infinity)
        },
        practice(c) {
          clearTimeout(hide)
          clearTimeout(hideMoment)
          setPractice(c)
          setTried(null)
          setToast(false)
          setMoment(false)
          offer.clear()
          said.clear()
          hud.restart()
          if (built) show()
        },
        attemptStart(_c, best) {
          hud.attemptStart(best && best.timeS)
        },
        attempt(a) {
          hud.attempt(a)
          later(() => { if (!dead && s.practice?.id === a.corner.id) setTried(a) })
        },
        camera(camera: DriveCamera) {
          if (camera !== live.current.settings.camera) live.current.onSettings({ ...live.current.settings, camera })
        },
        hud(f) {
          const t = performance.now()
          if (offer.corner) offer.tick(t / 1000, s.lastDriven())
          hud.offer(offer.corner && offer.text)
          hud.draw(f, t)
          said.draw(f.coach, f.brake, f.throttle, t / 1000)
          hud.tag(view.ghostScreen)
        },
        lap(r, outcome, against) {
          hud.lap(r)
          hud.best(s.book.bestS)
          const n = ++laps
          const seen = lastNotes = notes
          if (outcome.verdict) said.busy(MOMENT_MS / 1000 + 0.4)
          if (outcome.verdict) setOffs(spoiled = 0)
          // The lap that was chased may have been replaced by this one: call it what it is now.
          const name = s.mode === 'last' ? 'the lap before' : s.mode === 'best' && outcome.verdict === 'best' ? 'your old best' : whoText(s.mode, who?.name)
          const rec = s.book
          later(() => {
            rec.save()
            if (dead) return
            const review = r.trace && against ? reviewLap(r.trace, against, zones) : []
            const won = outcome.verdict ? medalWon(targets, Number.isNaN(outcome.bestGapS) ? null : r.timeS - outcome.bestGapS, r.timeS) : null
            setDone({ n, result: r, outcome, review, who: name, notes: seen, won })
            s.book.save()
            // Already practising a corner: the lap is in the pause menu when it is wanted.
            if (s.practice) return
            setToast(true)
            setMoment(true)
            const lost = outcome.verdict && headlines(review).lost
            const most = lost && s.corners.find((c) => c.label === lost.zone.label)
            if (most) offer.most(most, s.lastDriven(), performance.now() / 1000, RESULT_MS / 1000)
            clearTimeout(hide)
            clearTimeout(hideMoment)
            hide = window.setTimeout(() => setToast(false), RESULT_MS)
            hideMoment = window.setTimeout(() => setMoment(false), MOMENT_MS)
          })
        },
      },
    })
    built = true
    session.current = s
    parts.current = {
      setVolume: (v) => audio.setVolume(v),
      setAssists: (a) => {
        physics.setAssists(a)
        s.book.save()
        const b = new LapBook(file.raceId, a, model.length)
        s.setBook(b)
        setBook(b)
        setOffs(spoiled = 0)
        setTried(null)
        show()
      },
      chase(m, d) {
        who = d ?? who
        s.setChase(m, who?.trace ?? null)
        show()
      },
      setGuide: (on) => view.setGuide(on),
      setCoach: (l, sound) => { s.setCoach(l, sound); said.setLevel(l) },
    }
    show()
    const first = s.corners.find((c) => c.id === firstCorner)
    if (first) s.practise(first)
    view.setGuide(live.current.settings.guide)
    void view.ready.then(() => { if (!dead) s.begin() })
    audio.setVolume(live.current.settings.volume)
    audio.start().catch(() => {})

    const size = () => view.resize(box.clientWidth, box.clientHeight)
    const ro = new ResizeObserver(size)
    ro.observe(box)
    size()

    let id = 0
    const probe = new URLSearchParams(location.search).has('probe') ? { frames: [] as number[], work: [] as number[], last: 0 } : null
    const frame = (now: number) => {
      id = requestAnimationFrame(frame)
      const t0 = probe ? performance.now() : 0
      s.frame(now)
      if (probe) {
        if (probe.last) probe.frames.push(now - probe.last)
        probe.last = now
        probe.work.push(performance.now() - t0)
      }
    }
    id = requestAnimationFrame(frame)

    // A pad press does not let a page make sound; a key or a click does.
    const wake = () => { setMute(false); if (s.phase === 'run' || s.phase === 'count') audio.start().catch(() => {}) }
    setMute(navigator.userActivation ? !navigator.userActivation.hasBeenActive : false)
    const away = () => s.pause('away')
    const hidden = () => { if (document.hidden) s.pause('away') }
    view.onLost = () => s.pause('graphics')
    const quiet = matchMedia('(prefers-reduced-motion: reduce)')
    const still = () => view.setCalm(quiet.matches)
    quiet.addEventListener('change', still)
    let pad = input.device().kind === 'pad'
    const off = input.onDevice((d) => {
      const was = pad
      pad = d.kind === 'pad'
      if (was && !pad && ![...navigator.getGamepads()].some((g) => g?.connected)) s.pause('pad')
    })
    addEventListener('pointerdown', wake)
    addEventListener('keydown', wake)
    addEventListener('blur', away)
    document.addEventListener('visibilitychange', hidden)
    if (import.meta.env.DEV && probe) Object.assign(window, { __drive: { session: s, view, probe, track, start, physics } })

    return () => {
      dead = true
      cancelAnimationFrame(id)
      clearTimeout(hide)
      clearTimeout(hideMoment)
      clearTimeout(hideTip)
      removeEventListener('pointerdown', wake)
      removeEventListener('keydown', wake)
      removeEventListener('blur', away)
      document.removeEventListener('visibilitychange', hidden)
      quiet.removeEventListener('change', still)
      off()
      ro.disconnect()
      hud.dispose()
      s.dispose()
      audio.dispose()
      view.dispose()
      session.current = null
      parts.current = null
    }
  }, [track, input, start, file, model, map, zones, targets, firstCorner])

  useEffect(() => { parts.current?.setVolume(settings.volume) }, [settings.volume])
  useEffect(() => { parts.current?.setGuide(settings.guide) }, [settings.guide])
  useEffect(() => { parts.current?.setCoach(settings.coach, settings.coachSound) }, [settings.coach, settings.coachSound])

  const aids = (a: Assists) => {
    if (assistsKey(a) === assistsKey(assists)) return
    onAssists(a)
    parts.current?.setAssists(a)
    setChanged(true)
  }
  const resume = useCallback(() => {
    if (changed) session.current?.restart(true)
    else session.current?.resume()
    setChanged(false)
  }, [changed])
  const again = useCallback(() => { setChanged(false); session.current?.restart(true) }, [])
  const practise = useCallback((c: PracticeCorner) => { setChanged(false); session.current?.practise(c, true) }, [])
  const fullLaps = useCallback(() => { setChanged(false); session.current?.leavePractice() }, [])
  const bestAt = useCallback((c: PracticeCorner) => session.current?.bestAttempt(c)?.timeS ?? null, [])
  // The start screen reads the laps before this page has gone.
  const leave = useCallback(() => { session.current?.book.save(); onLeave() }, [onLeave])

  // Only the last thing asked for counts: a slow answer must not undo a later choice.
  const wanted = useRef(0)
  const pick = async (m: ChaseMode, code: string | null) => {
    const id = ++wanted.current
    setProblem(null)
    setFetching(null)
    let d: Driver | null = null
    if (m === 'driver') {
      const c = code ?? driver?.code ?? fairDriver(file.ghosts, session.current?.book.bestS ?? null)
      setFetching(c)
      try {
        d = await loadDriver(c)
      } catch (e) {
        console.warn(e)
        if (id === wanted.current) { setFetching(null); setProblem('That lap could not be fetched. Nothing has changed.') }
        return
      }
      if (id !== wanted.current) return
      setFetching(null)
      setDriver(d)
    }
    parts.current?.chase(m, d)
    onChase(m, m === 'driver' ? d!.code : driver?.code ?? null)
  }

  // While driving, nothing on the page may hold the focus: Space would press it.
  useEffect(() => {
    if (phase.p === 'run' || phase.p === 'count') (document.activeElement as HTMLElement | null)?.blur?.()
  }, [phase.p])

  const real = mode === 'driver' && !practice ? driver : null
  const drv = accent(real?.color ?? SELF_COLOR)
  const keys = useMemo(() => ({ again: buttonFor('Try that corner again', device), restart: buttonFor('Restart the lap', device), pause: buttonFor('Pause', device) }), [device])
  const notes = practice ? [] : real ? [`Chasing ${surname(real.name)}, lap ${real.lap}`, 'Reconstructed from telemetry'] : chasing ? [`Chasing ${whoText(mode, undefined)}`] : []
  const card = done && moment ? momentOf(done) : null
  // Without a picture practice never began: the corner chosen at the start is still the one.
  const retry = () => onRetry(failed ? firstCorner : practice?.id ?? null, driver)
  if (failed) return <Trouble input={input} title="No 3D here" text="This browser could not start WebGL. Turn on hardware acceleration in its settings, or try another browser." onRetry={retry} onLeave={onLeave} />

  return (
    <main className="rp-root dr-run" data-phase={phase.p} data-chase={real ? 'driver' : 'self'} style={{ '--drv': drv, '--drv-ink': inkOn(drv) } as React.CSSProperties}>
      <div className="dr-view" ref={host} />
      <Hud ref={hudRoot} map={map} tag={real?.code ?? (mode === 'last' && !practice ? 'LAST' : 'BEST')} notes={notes} aids={aidsText(assists)} sectors={file.track.sectorS != null} keys={keys} practice={practice} stretch={stretch}
        moment={card && <MomentCard key={done!.n} m={card}><NextUp targets={targets} bestS={book.bestS} won={done!.won} /></MomentCard>}>
        {done && toast && phase.p !== 'paused' && <Result done={done} book={book} targets={targets} />}
        {tip && !practice && !assists.brakeHelp && <p className="dr-tip"><b>Leaving the road a lot?</b> Brake help can slow the car when you are too late. It is in the pause menu.</p>}
      </Hud>
      {phase.p === 'wait' && <div className="dr-wait"><h1 className="rp-display">{file.circuit}</h1><div className="dr-loadbar" role="progressbar" aria-label="Loading the track"><i /></div></div>}
      {phase.p === 'count' && <div className="dr-count rp-display" key={phase.count} aria-live="assertive">{phase.count}</div>}
      {mute && phase.p !== 'paused' && <p className="dr-mute">Press a key or click once for sound</p>}
      {phase.p === 'paused' && (
        <Pause input={input} track={track} targets={targets} practice={practice} tried={tried} bestAt={bestAt} onPractise={practise} onFullLaps={fullLaps} why={phase.why ?? 'player'} done={done} book={book} mode={mode} driver={driver} fetching={fetching} problem={problem} assists={assists} settings={settings} changed={changed}
          offs={offs >= OFFS && !assists.brakeHelp} onChase={pick}
          onResume={resume} onRestart={again} onLeave={leave} onAssists={aids} onSettings={(v) => { onSettings(v); input.configure(v) }} />
      )}
      {phase.p === 'lost' && <Trouble input={input} title={PAUSED.graphics[0]} text={PAUSED.graphics[1]} onRetry={retry} onLeave={onLeave} />}
    </main>
  )
}

/** One line under a lap's time: what it earned, or else what to aim for. */
function NextUp({ targets, bestS, won }: { targets: Targets; bestS: number | null; won?: Medal | null }) {
  return <span className="dr-next-up">{won ? <><MedalTag medal={won} /> earned</> : <>Next target <b className="rp-mono">{fmtLapTime(nextTarget(targets, bestS).timeS)}</b></>}</span>
}

/** Read in two glances on the next straight. What got better comes first. */
function Result({ done, book, targets }: { done: Done; book: LapBook; targets: Targets }) {
  const { result, outcome: o, who } = done
  if (!o.verdict) {
    return (
      <div className="dr-result" role="status">
        <p className="dr-void">Lap {done.n} did not count</p>
        <p>{result.why ? `${WHY[result.why]}.` : 'It took too long to record.'} {book.bestS == null ? 'The next one can be your lap to beat.' : 'Your best still stands.'}</p>
      </div>
    )
  }
  const { lost } = headlines(done.review)
  // On a best lap the purple sectors speak for themselves: name the corner instead.
  const up = improvement(done, o.verdict !== 'best')
  const quicker = o.gapS < 0
  const gap = gapText(o.gapS, who)
  const gapLine = gap && <p key="gap" data-state={quicker ? 'ahead' : 'behind'} className="dr-result-gap">{gap}</p>
  return (
    <div className="dr-result" role="status">
      {o.first && <p className="dr-record">Your first counted lap. Chase it.</p>}
      {quicker && gapLine}
      {up && <p className="dr-up">{up.text}</p>}
      {!quicker && gapLine}
      {lost && <p><b>Most to find: {lost.zone.label}, {lost.lostS.toFixed(2)}{'\u00a0'}s</b>{lost.why && <span>{lost.why}</span>}</p>}
      {o.verdict === 'best' && book.log.n > 2 && book.gained >= 0.01 && <p>{book.gained.toFixed(2)}{'\u00a0'}s found since your {book.log.fromStart ? 'first lap' : 'earlier best'}.</p>}
      <TargetLine targets={targets} bestS={book.bestS} won={done.won} />
    </div>
  )
}

/** One stretch of the lap. A corner is also the way into practising it. */
function ReviewRow({ z, most, corner, onPractise }: { z: ZoneResult; most: number; corner: PracticeCorner | undefined; onPractise: (c: PracticeCorner) => void }) {
  const row = (
    <>
      <b>{z.zone.label}{corner && <small><span>Practise</span></small>}</b>
      <i><u style={{ transform: `scaleX(${(-z.lostS / most).toFixed(3)})` }} /></i>
      <em className="rp-mono">{deltaText(z.lostS)}</em>
      <span>{z.why ?? ''}</span>
    </>
  )
  return corner ? <button type="button" data-nav onClick={() => onPractise(corner)}>{row}</button> : <div>{row}</div>
}

interface PauseProps {
  input: InputSource; track: LoadedTrack; targets: Targets; why: PauseWhy; done: Done | null; book: LapBook; mode: ChaseMode; driver: Driver | null; fetching: string | null; problem: string | null
  assists: Assists; settings: Settings; changed: boolean
  /** The player keeps leaving the road and has no brake help. */
  offs: boolean
  practice: PracticeCorner | null
  /** The last attempt that was finished at that corner. */
  tried: Attempt | null
  /** Your best counted attempt with these aids, seconds. */
  bestAt: (c: PracticeCorner) => number | null
  onPractise: (c: PracticeCorner) => void
  onFullLaps: () => void
  onChase: (mode: ChaseMode, code: string | null) => void
  onResume: () => void; onRestart: () => void; onLeave: () => void; onAssists: (a: Assists) => void; onSettings: (s: Settings) => void
}

export function Pause({ input, track, targets, why, done, book, mode, driver, fetching, problem, assists, settings, changed, offs, practice, tried, bestAt, onPractise, onFullLaps, onChase, onResume, onRestart, onLeave, onAssists, onSettings }: PauseProps) {
  const { file } = track
  const root = useRef<HTMLDivElement>(null)
  const chaseOpener = useRef<HTMLButtonElement>(null)
  const cornerOpener = useRef<HTMLButtonElement>(null)
  const [open, setOpen] = useState<'chase' | 'corners' | null>(null)
  const [planned, setPlanned] = useState(false)
  const tester = useTester()
  const show = (what: 'chase' | 'corners' | null) => {
    setOpen(what)
    const find = (q: string) => root.current?.querySelector<HTMLElement>(q)
    if (what) requestAnimationFrame(() => (what === 'chase' ? find('.dr-chase [aria-checked="true"]') : find('.dr-corners [data-most]') ?? find('.dr-corners button'))?.focus())
    else (open === 'corners' ? cornerOpener : chaseOpener).current?.focus()
  }
  useMenu(root, input, { back: () => (open ? show(null) : onResume()), action: (a) => a === 'restart' && onRestart() }, !tester.open)
  const corners = cornersFor(track)
  // The book is another one when the aids are, and so are the attempts.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const bests = useMemo(() => new Map(corners.flatMap((c) => { const t = bestAt(c); return t == null ? [] : [[c.id, t] as const] })), [corners, bestAt, book])
  const cornerOf = (label: string) => corners.find((c) => c.label === label)
  const worst = done?.result.valid ? headlines(done.review).lost : null
  const most = worst ? cornerOf(worst.zone.label)?.id : null
  const [title, text] = PAUSED[why]
  const biggest = Math.max(0.2, ...(done?.review.map((z) => Math.abs(z.lostS)) ?? []))
  const up = done && improvement(done)
  const code = driver?.code ?? fairDriver(file.ghosts, book.bestS)
  const plan = done && settings.coach !== 'off' ? planRows(done.notes) : []
  return (
    <div className="dr-pause" role="dialog" aria-modal="true" aria-label={title} ref={root}>
      <nav>
        <h1 className="rp-display">{title}</h1>
        {text && <p>{text}</p>}
        <button type="button" data-nav data-first className="dr-item rp-display" onClick={onResume}>{changed ? 'Start again' : 'Carry on'}</button>
        <button type="button" data-nav className="dr-item rp-display" onClick={onRestart}>{practice ? 'Try again' : 'Restart the lap'}</button>
        {practice ? <button type="button" data-nav className="dr-item rp-display" onClick={onFullLaps}>Back to full laps</button> : (
          <>
            <button type="button" data-nav className="dr-item rp-display" ref={cornerOpener} aria-expanded={open === 'corners'} onClick={() => show(open === 'corners' ? null : 'corners')}>Practise a corner</button>
            <button type="button" data-nav className="dr-item rp-display" ref={chaseOpener} aria-expanded={open === 'chase'} onClick={() => show(open === 'chase' ? null : 'chase')}>Change who to chase</button>
          </>
        )}
        <button type="button" data-nav className="dr-item rp-display" onClick={onLeave}>Track and controls</button>
        <button type="button" data-nav className="dr-item rp-display" onClick={tester.show}>Test controller</button>
        {!practice && (
          <div className="dr-nav-foot">
            <TargetLine targets={targets} bestS={book.bestS} />
            {done && done.review.length > 0 && open !== 'chase' && <Progress book={book} small targets={targets} />}
          </div>
        )}
      </nav>
      {practice ? (
        <section>
          <h2 className="rp-display">{practice.label}</h2>
          <dl className="dr-try-sum">
            <div><dt>Your best</dt><dd className="rp-display">{bests.has(practice.id) ? tryTime(bests.get(practice.id)!) : 'No time'}</dd></div>
            {tried && <div data-kind={attemptWords(tried).kind}><dt>Last try</dt><dd className="rp-display">{tryTime(tried.timeS)}</dd><dd>{attemptWords(tried).head}</dd></div>}
          </dl>
          <p className="dr-fine">{tried && !tried.counted && tried.why ? `${WHY[tried.why]}.` : 'Practice leaves your laps alone.'}</p>
          <h2 className="rp-display">Another corner</h2>
          <Corners track={track} corners={corners} bests={bests} current={practice.id} onPick={onPractise} />
        </section>
      ) : open === 'corners' ? (
        <section>
          <h2 className="rp-display">Practise a corner</h2>
          <p className="dr-fine">Each try starts just before the corner, already moving. This lap ends here; your best laps are left alone.</p>
          <Corners track={track} corners={corners} bests={bests} most={most} onPick={onPractise} />
        </section>
      ) : open === 'chase' ? (
        <section className="dr-you" data-mode={mode}>
          <h2 className="rp-display">Who are you chasing?</h2>
          <ChaseChoices book={book} file={file} mode={mode} driver={code} onPick={(m) => onChase(m, null)} />
          <p className="dr-fine" role="status">{problem ?? (fetching ? 'Fetching the lap' : 'Your lap goes on when you carry on.')}</p>
          {mode === 'driver' ? <DriverList file={file} driver={fetching ?? code} onPick={(c) => onChase('driver', c)} /> : <Progress book={book} targets={targets} />}
        </section>
      ) : (
        <section>
          <h2 className="rp-display">{done ? `Lap ${done.n}` : 'Your laps here'}</h2>
          {done && (
            <>
              <p className="dr-review-sum"><b className="rp-mono">{fmtLapTime(done.result.timeS)}</b> {done.result.valid ? gapText(done.outcome.gapS, done.who) || 'The lap to beat' : `Not counted: ${WHY[done.result.why!].toLowerCase()}`}</p>
              {up && done.result.valid && <p className="dr-up">{up.text}</p>}
            </>
          )}
          {plan.length > 0 && done!.review.length > 0 && (
            <div className="dr-seg dr-tabs" role="radiogroup" aria-label="What to compare with">
              <button type="button" data-nav role="radio" aria-checked={!planned} onClick={() => setPlanned(false)}>Time</button>
              <button type="button" data-nav role="radio" aria-checked={planned} onClick={() => setPlanned(true)}>Technique</button>
            </div>
          )}
          {plan.length > 0 && (planned || !done!.review.length) ? (
            <>
              <table className="dr-plan">
                <thead><tr><th scope="col">Corner</th><th scope="col">Braking</th><th scope="col">Slowest</th><th scope="col">Throttle</th></tr></thead>
                <tbody>
                  {plan.map((r) => <tr key={r.label}><th scope="row">{r.label}</th>{[r.brake, r.speed, r.power].map((c, i) => <td key={i} data-state={c.state}>{c.text}</td>)}</tr>)}
                </tbody>
              </table>
              <p className="dr-fine">Compared with the coach’s plan: a lap to copy, not the limit. Yellow is worth a look.</p>
            </>
          ) : done && done.review.length > 0 ? (
            <>
              <ol className="dr-review">
                {done.review.map((z) => (
                  <li key={z.zone.from} data-state={Math.abs(z.lostS) < 0.05 ? 'level' : z.lostS > 0 ? 'behind' : 'ahead'}>
                    <ReviewRow z={z} most={biggest} corner={cornerOf(z.zone.label)} onPractise={onPractise} />
                  </li>
                ))}
              </ol>
              <p className="dr-fine">{done.review.some((z) => cornerOf(z.zone.label)) && 'Choose a corner to practise it. '}Compared with {done.who}. Each stretch runs from the braking for a corner to the braking for the next. Under 0.05{'\u00a0'}s is too close to call.</p>
            </>
          ) : book.bestS != null ? <><Progress book={book} targets={targets} /><p className="dr-fine">Finish a lap with something to chase and you will see, corner by corner, where time was found.</p></>
            : <p className="dr-fine">Finish a lap with at least one wheel on the track all the way round. It becomes the lap to beat.</p>}
        </section>
      )}
      <section>
        <h2 className="rp-display">How much help?</h2>
        <PresetField assists={assists} settings={settings} onPick={(a, s) => { onAssists(a); onSettings(s) }} />
        <CoachFields value={settings} onChange={onSettings} />
        <h2 className="rp-display">Driving aids</h2>
        {offs && (
          <div className="dr-offer">
            <p>Leaving the road a lot? Brake help slows the car when you are too late for a corner.</p>
            <button type="button" className="rp-btn rp-line" data-nav onClick={() => onAssists({ ...assists, brakeHelp: true })}>Turn it on</button>
          </div>
        )}
        <p className="dr-fine">{practice ? (changed ? 'You start again with the new aids.' : 'Changing an aid starts a new try. Times with different aids are kept apart.') : changed ? 'The lap starts again with the new aids.' : 'Changing an aid restarts the lap. Laps with different aids are kept apart.'}</p>
        <AidsFields value={assists} onChange={onAssists} />
        <h2 className="rp-display">Sound and controller</h2>
        <SettingsFields value={settings} onChange={onSettings} />
      </section>
      {tester.open && <Tester input={input} settings={settings} onClose={tester.close} />}
    </div>
  )
}
