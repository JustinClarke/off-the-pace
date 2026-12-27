// One run on one track: the frame loop, the lap flow and the pause. No React and no DOM in here, so it can be tested.
import { FINISHED, INVALID, LapTimer, SECTOR, STARTED, type LapResult } from '../core/lap'
import type { LapBook, Outcome } from '../core/book'
import { AttemptTimer, lastCorner, PracticeBook, practiceCorners, type Attempt, type PracticeCorner } from '../core/practice'
import type { Reference } from '../core/reference'
import type { ChaseMode } from '../core/store'
import { newPose, poseAt, timeAt, type Trace } from '../core/trace'
import { STEP, type Action, type CarPhysics, type CarSim, type Coach, type CoachLevel, type CoachNow, type Controls, type CornerNote, type DriveAudio, type DriveCamera, type DriveView, type GhostPose, type InputSource, type LoadedTrack } from '../core/types'
import { clamp, mod, wrapAngle } from '../../replay/onboard/math'
import { newPathPoint, sampleArray, samplePath } from '../../replay/onboard/track'
import { feelOf, tapBrake, type Motors } from '../input/feel'
import { CueGate } from './coaching'
import { blendCar, copyCar, createLoop, MAX_FRAME_S, newCar } from './loop'

/** wait: the car and the road are not drawn yet. lost: the graphics are gone. */
export type Phase = 'wait' | 'count' | 'run' | 'paused' | 'lost'
export type PauseWhy = 'player' | 'away' | 'pad' | 'graphics'

/** One of the three counts before the car is yours. */
const COUNT_S = 0.75
const WRONG_WAY_S = 0.7
/** From the end of an attempt to the start of the next: long enough to read two words and a number. */
export const PUT_BACK_S = 2

/** Everything the HUD draws from. One object, refilled every frame. */
export interface HudFrame {
  car: CarSim
  ghost: GhostPose
  ghostShown: boolean
  /** Where the rival is in the world. */
  ghostX: number
  ghostZ: number
  running: boolean
  lapTime: number
  valid: boolean
  /** Seconds to the rival at this place, + = behind. NaN when there is nothing to compare. */
  delta: number
  wrongWay: boolean
  passed: number
  /** null when there is no advice to give. */
  coach: Readonly<CoachNow> | null
  /** The player's own pedals, before any driving aid. */
  brake: number
  throttle: number
  /**
   * The corner being practised; null on full laps. Then `running`, `lapTime`, `valid`, `delta` and the ghost are the attempt's, and
   * stay at its result once it is over, until the car is put back.
   */
  practice: PracticeCorner | null
  /** The attempt is over and the car is about to be put back. */
  over: boolean
}

export interface SessionEvents {
  phase(p: Phase, why: PauseWhy | null, count: number): void
  /** A sector was completed: its number (0..2), the gap to the chased lap's (NaN when there is none), and whether it is the player's best yet. */
  sector(i: number, timeS: number, diffS: number, own: boolean): void
  invalid(why: LapResult['why']): void
  lapStart(): void
  /** `against` is the lap that was being chased, which may just have been replaced by this one. */
  lap(r: LapResult, o: Outcome, against: Trace | null): void
  /** The lap being chased is now this one: null when there is none yet. */
  chasing(t: Trace | null): void
  camera(c: DriveCamera): void
  /** A corner is behind the car. `lap`: is it part of the lap being driven, or the end of the one just finished? null = no timed lap. */
  note(n: CornerNote, lap: 'this' | 'last' | null): void
  hud(f: HudFrame): void
  /** Practice of this corner has begun; null = back to full laps. `invalid` and `note` come in practice too, the lap events never do. */
  practice?(c: PracticeCorner | null): void
  /** The car is at the start of the stretch. `best` is the attempt to beat, and the ghost. */
  attemptStart?(c: PracticeCorner, best: Trace | null): void
  attempt?(a: Attempt): void
}

export interface SessionParts {
  track: LoadedTrack
  physics: CarPhysics
  input: InputSource
  audio: DriveAudio
  view: DriveView
  camera: DriveCamera
  /** Where every lap starts from, whoever is being chased. */
  start: Reference
  book: LapBook
  chase: ChaseMode
  /** The real driver's lap, for chase = driver. */
  driver: Trace | null
  coach: Coach
  coachLevel: CoachLevel
  coachSound: boolean
  on: SessionEvents
}

/** Far enough before the line to settle, but past the last corner and not in a long bend, so the lap starts on a straight. */
export function runUp({ model: m, file }: LoadedTrack): number {
  const last = file.track.corners.reduce((a, c) => Math.max(a, c.s), 0)
  let i = m.n - 1
  while (i > m.n / 2 && Math.abs(m.yaw[i] - m.turn - m.yaw[0]) < 0.2) i--
  return clamp(Math.min(m.length - last - 45, (m.n - i) * m.step), 90, 320)
}

export class Session {
  phase: Phase = 'wait'
  camera: DriveCamera
  readonly timer: LapTimer
  readonly frameInfo: HudFrame
  private why: PauseWhy | null = null
  private countLeft = 3 * COUNT_S
  private countShown = 0
  private readonly loop = createLoop()
  private readonly before = newCar()
  private readonly drawn = newCar()
  private readonly ghost = newPose()
  private readonly ctl: Controls = { steer: 0, throttle: 0, brake: 0, drs: false, shiftUp: false, shiftDown: false }
  private readonly at = newPathPoint()
  private rival: Trace | null = null
  private rivalSplits: [number, number, number] | null = null
  private alpha = 1
  private wrongFor = 0
  /** Hardest hit of any step in this frame: one lasts a single step, and a frame has several. */
  private knock = 0
  /** The same, fading, for the rumble. */
  private jolt = 0
  /** Runs the beats of the rumble. */
  private clock = 0
  /** When the coach last called for the brakes, on the same clock. */
  private tapped = -9
  private readonly motors: Motors = { strong: 0, weak: 0 }
  private ups = 0
  private downs = 0
  private lastNow = -1
  private readonly cues: CueGate
  /** Metres driven, for telling one lap's corner from the next lap's. */
  private gone = 0
  /** Times over the line since the car was last put at the start. */
  private crossed = 0
  /** `gone` when the car was last put at a start. */
  private placed = 0
  /** Every corner that can be practised, in track order. */
  readonly corners: readonly PracticeCorner[]
  readonly attempt: AttemptTimer
  private tries: PracticeBook
  private corner: PracticeCorner | null = null
  private toBeat: Trace | null = null
  /** The gap the last attempt ended with. */
  private endGap = NaN
  /** Seconds until the car is put back; 0 = not waiting. */
  private backIn = 0

  constructor(private readonly p: SessionParts) {
    this.camera = p.camera
    this.timer = new LapTimer(p.track.model.length, p.track.file.track.sectorS)
    this.frameInfo = { car: this.drawn, ghost: this.ghost, ghostShown: false, ghostX: 0, ghostZ: 0, running: false, lapTime: 0, valid: true, delta: NaN, wrongWay: false, passed: 0, coach: null, brake: 0, throttle: 0, practice: null, over: false }
    this.corners = practiceCorners(p.track, p.coach.plan)
    this.attempt = new AttemptTimer(p.track.model.length)
    this.tries = this.practiceBook()
    this.cues = new CueGate()
    this.setCoach(p.coachLevel, p.coachSound)
    this.follow()
    this.place()
  }

  get car(): Readonly<CarSim> { return this.p.physics.car }

  get book(): LapBook { return this.p.book }
  get mode(): ChaseMode { return this.p.chase }
  get chased(): Trace | null { return this.rival }

  /** Change what is being chased, at any moment. Both laps began at the line, so the lap in progress simply goes on. */
  setChase(mode: ChaseMode, driver: Trace | null = this.p.driver) {
    this.p.chase = mode
    this.p.driver = driver
    this.follow()
  }

  /** Other driving aids: other laps. */
  setBook(b: LapBook) {
    this.p.book = b
    this.follow()
    this.tries.save()
    this.tries = this.practiceBook()
    // An attempt cannot be half with one set of aids and half with another.
    if (this.corner) this.place()
  }
  private practiceBook() { return new PracticeBook(this.p.book.raceId, this.p.book.aids, this.p.track.model.length) }

  /** The corner being practised, or null. */
  get practice(): PracticeCorner | null { return this.corner }
  /** Best counted attempt at a corner with these aids. */
  bestAttempt(c: PracticeCorner): Trace | null { return this.tries.best(c) }

  /** Drive this corner again and again. `count` for coming from a menu; without it the car is yours at once. */
  practise(c: PracticeCorner, count = false) {
    if (this.phase === 'lost') return
    this.corner = c
    this.p.on.practice?.(c)
    // Before the first picture there is nothing to start: begin() does that.
    if (this.phase === 'wait') this.place()
    else this.restart(count)
  }

  /** Back to full laps, on the run to the line. */
  leavePractice(count = true) {
    if (!this.corner || this.phase === 'lost') return
    this.corner = null
    this.p.on.practice?.(null)
    if (this.phase === 'wait') this.place()
    else this.restart(count)
  }

  /** The corner the car is in or has most recently left since it was last put at the start; null before the first. */
  lastDriven(): PracticeCorner | null {
    const L = this.p.track.model.length
    const c = lastCorner(this.corners, this.car.s, L)
    return c && mod(this.car.s - c.turnIn, L) <= this.gone - this.placed ? c : null
  }

  /** "Try that again": the corner just driven, or the one being practised. */
  again() {
    const c = this.corner ?? this.lastDriven()
    if (!c) return
    if (this.corner) this.restart()
    else this.practise(c)
  }

  /** How much the coach says, from the next frame on. It never touches the car or the lap. */
  setCoach(level: CoachLevel, sound: boolean) {
    this.p.coachLevel = level
    this.p.coachSound = sound
    this.p.view.setCoach(level === 'off' ? null : this.p.coach.plan, level)
  }

  private follow() {
    const { chase, book, driver } = this.p
    const t = chase === 'driver' ? driver : ((chase === 'last' ? book.last : book.best)?.trace ?? null)
    if (t === this.rival) return
    this.rival = t
    const m = this.p.track.file.track.sectorS
    this.rivalSplits = m && t ? [timeAt(t, m[0]), timeAt(t, m[1]) - timeAt(t, m[0]), t.timeS - timeAt(t, m[1])] : null
    this.p.on.chasing(t)
  }

  /** Everything is drawn: start the count. */
  begin() {
    if (this.phase === 'wait') this.countDown()
  }

  /** Straight back to the run to the line, or to the start of the corner being practised. `count` gives the driver a moment to get their hands back on the controls. */
  restart(count = false) {
    this.place()
    if (count) this.countDown()
    else this.enter('run', null)
  }

  /** Back on the road beside where the car is, pointing along it, still rolling. The lap no longer counts. */
  recover() {
    const { model } = this.p.track
    const s = this.car.s
    const half = Math.max(0, Math.min(sampleArray(model, model.halfL, s), sampleArray(model, model.halfR, s)) - 1.6)
    this.p.physics.reset(s, clamp(this.p.start.lat(s), -half, half), Math.min(22, this.p.start.v(s) * 0.6))
    if (this.corner) {
      if (this.attempt.moved(this.car)) this.spoiled('recover')
    } else {
      const was = this.timer.valid
      this.timer.moved(this.car.s)
      if (was && !this.timer.valid) this.spoiled('recover')
    }
    this.settle()
  }

  pause(why: PauseWhy) {
    // The graphics can go while the menu is up, and then there is nothing to carry on to.
    if (this.phase === 'lost' || ((this.phase === 'wait' || this.phase === 'paused') && why !== 'graphics')) return
    this.quiet()
    this.tries.save()
    this.p.view.coachNow(null)
    this.enter(why === 'graphics' ? 'lost' : 'paused', why)
  }

  resume() {
    if (this.phase !== 'paused') return
    // Nothing is left of an attempt that was over: count down to the next one.
    if (this.backIn > 0) this.place()
    this.countDown()
  }

  nextCamera() {
    this.setCamera(this.camera === 'chase' ? 'far' : this.camera === 'far' ? 'onboard' : 'chase')
  }
  setCamera(c: DriveCamera) {
    this.camera = c
    this.p.view.setCamera(c)
    this.p.on.camera(c)
  }

  act(a: Action) {
    if (a === 'camera') this.nextCamera()
    else if (a === 'pause') this.pause('player')
    else if (a === 'restart' && this.phase === 'run') this.restart()
    else if (a === 'recover' && this.phase === 'run') this.recover()
    else if (a === 'again' && this.phase === 'run') this.again()
  }

  /** One screen frame. `now` in milliseconds. While paused the picture stands still and the menus read the buttons. */
  frame(now: number) {
    const dt = this.lastNow < 0 ? 0 : Math.max(0, (now - this.lastNow) / 1000)
    this.lastNow = now
    if (this.phase === 'paused' || this.phase === 'lost') return
    const { input, physics } = this.p
    // Buttons first, then the sticks, then straight into the physics: nothing waits for the next frame.
    for (const a of input.takeActions()) this.act(a)
    if ((this.phase as Phase) === 'paused') return
    if (this.phase === 'run' && this.backIn > 0 && (this.backIn -= Math.min(dt, MAX_FRAME_S)) <= 0) this.place()
    const c = input.poll(dt, physics.car.v)
    if (this.phase === 'wait') {
      this.draw(dt)
      return
    }
    if (this.phase === 'count') {
      this.countLeft -= Math.min(dt, 0.1)
      const n = Math.ceil(this.countLeft / COUNT_S)
      if (n <= 0) {
        this.p.audio.cue('go')
        this.enter('run', null)
      } else if (n !== this.countShown) {
        this.countShown = n
        this.p.audio.cue('count')
        this.p.on.phase('count', null, n)
      }
      this.draw(dt)
      return
    }
    this.ctl.steer = c.steer
    this.ctl.throttle = c.throttle
    this.ctl.brake = c.brake
    this.ctl.drs = c.drs
    // A gear change lasts one poll: count it, and let each one reach exactly one step, on this frame or a later one.
    if (c.shiftUp) this.ups++
    if (c.shiftDown) this.downs++
    this.knock = 0
    this.alpha = this.loop.advance(dt, this.step)
    this.feel(dt)
    this.draw(dt)
  }

  dispose() {
    this.quiet()
    this.tries.save()
    this.phase = 'paused'
  }

  private readonly step = (last: boolean) => {
    const { physics, on } = this.p
    if (last) copyCar(physics.car, this.before)
    this.ctl.shiftUp = this.ups > 0
    this.ctl.shiftDown = this.downs > 0
    if (this.ups > 0) this.ups--
    if (this.downs > 0) this.downs--
    physics.step(this.ctl)
    if (physics.car.hit > this.knock) this.knock = physics.car.hit
    if (this.corner) {
      const ev = this.attempt.step(physics.car)
      if (ev & INVALID) this.spoiled(this.attempt.why)
      if (ev & FINISHED) this.attemptDone(this.corner)
      return
    }
    const had = this.timer.passed
    const ev = this.timer.step(physics.car)
    if (!ev) return
    if (ev & SECTOR) for (let i = had; i < this.timer.passed; i++) this.sector(i, this.timer.sectors[i], this.timer.valid)
    if (ev & FINISHED) this.finish(this.timer.last!)
    if (ev & STARTED) {
      this.crossed++
      this.p.book.lapStart()
      on.lapStart()
    }
    if (ev & INVALID) this.spoiled(this.timer.why)
  }

  private sector(i: number, t: number, counts: boolean) {
    const own = counts && this.p.book.sector(i, t)
    const d = this.rivalSplits ? t - this.rivalSplits[i] : NaN
    // The end of the last sector is the end of the lap, which has a sound of its own.
    if (i < 2 && counts && (own || d === d)) this.p.audio.cue(own || d < 0 ? 'sector-faster' : 'sector-slower')
    this.p.on.sector(i, t, d, own)
  }

  private finish(r: LapResult) {
    if (r.sectors) this.sector(2, r.sectors[2], r.valid)
    const against = this.rival
    const o = this.p.book.finish(r, against)
    if (o.verdict) {
      this.p.view.lapFlash(o.verdict)
      this.p.audio.cue(`lap-${o.verdict}`)
    }
    // A new best, or a new last lap, takes over here at the line, where both start level.
    this.follow()
    this.p.on.lap(r, o, against)
  }

  private attemptDone(c: PracticeCorner) {
    const a = this.tries.finish(c, this.attempt.last!)
    this.endGap = a.gapS
    this.backIn = PUT_BACK_S
    if (a.counted) this.p.audio.cue(a.best ? 'lap-best' : 'lap-slower')
    this.p.on.attempt?.(a)
  }

  private spoiled(why: LapResult['why']) {
    this.p.audio.cue('void')
    this.p.on.invalid(why)
  }

  private place() {
    const c = this.corner
    const s = c ? c.start : this.p.track.model.length - runUp(this.p.track)
    if (c) this.p.physics.reset(s, c.lat, c.v)
    else this.p.physics.reset(s, this.p.start.lat(s), this.p.start.v(s))
    this.timer.reset(this.car.s)
    this.crossed = 0
    this.placed = this.gone
    this.backIn = 0
    this.settle()
    // The car has just jumped: the one moment when a slow write goes unseen.
    this.tries.save()
    if (!c) {
      this.attempt.stop()
      return
    }
    this.toBeat = this.tries.best(c)
    this.attempt.start(this.car, c.length)
    this.p.on.attemptStart?.(c, this.toBeat)
  }

  /** The car has been moved: nothing may be drawn between the old place and the new one. */
  private settle() {
    copyCar(this.car, this.before)
    this.loop.clear()
    this.alpha = 1
    this.wrongFor = 0
    this.jolt = this.knock = 0
    this.ups = this.downs = 0
    this.p.input.forget()
    this.p.coach.reset()
    this.cues.reset()
  }

  private countDown() {
    this.countLeft = 3 * COUNT_S
    this.countShown = 3
    this.enter('count', null, 3)
    this.p.audio.cue('count')
  }

  private enter(p: Phase, why: PauseWhy | null, count = 0) {
    this.phase = p
    this.why = why
    this.p.on.phase(p, why, count)
  }
  get pausedBy() { return this.why }

  private quiet() {
    this.p.input.rumble(0, 0)
    this.p.audio.suspend()
  }

  /** What the pad says about the car: see input/feel.ts. */
  private feel(dt: number) {
    if (this.knock > this.jolt) this.jolt = this.knock
    const m = tapBrake(feelOf(this.car, this.jolt, this.clock += dt, this.motors), this.clock - this.tapped)
    this.p.input.rumble(m.strong, m.weak)
    this.jolt = this.jolt < 0.3 ? 0 : this.jolt * Math.exp(-dt / 0.12)
  }

  /** The coach watches every moment of driving, so its notes are whole even if it is switched on halfway round. */
  private advise(dt: number): Readonly<CoachNow> | null {
    if (this.phase !== 'run') return null
    const { coach, coachLevel, coachSound, audio, on, track } = this.p
    const c = this.drawn
    const t = Math.min(dt, MAX_FRAME_S)
    this.gone += Math.abs(c.v) * t
    const now = coach.update(c, t)
    const note = coach.takeNote()
    if (note) {
      const half = track.model.length / 2
      const late = note.corner.apex > half && c.s < half
      // The coach fills one note again and again.
      on.note({ ...note }, late ? (this.crossed > 1 ? 'last' : null) : this.crossed ? 'this' : null)
    }
    const w = c.wheels
    const away = w[0] === 'verge' && w[1] === 'verge' && w[2] === 'verge' && w[3] === 'verge'
    // An attempt that is over has no next corner: the car is about to be put back.
    if (coachLevel === 'off' || away || this.frameInfo.wrongWay || this.backIn > 0) return null
    const cue = this.cues.next(now, this.gone)
    if (cue && coachSound) audio.cue(cue)
    if (cue === 'coach-brake') this.tapped = this.clock
    return now
  }

  private draw(dt: number) {
    const { track, view, audio, on } = this.p
    const f = this.frameInfo
    const t = this.timer
    blendCar(this.before, this.car, this.alpha, track.model.length, this.drawn)
    this.drawn.hit = this.phase === 'run' ? this.knock : 0
    // The picture is up to one step behind the physics, and so is the rival in it.
    const late = (1 - this.alpha) * STEP
    const c = this.corner
    f.practice = c
    f.over = c != null && this.backIn > 0
    if (c) {
      const a = this.attempt
      const best = this.toBeat
      f.running = true
      f.lapTime = f.over ? a.last!.timeS : a.time
      f.valid = a.valid
      f.passed = 0
      // The recording ends at the finish, and the ghost with it.
      const at = Math.max(0, a.time - late)
      f.ghostShown = best != null && a.running && at < best.timeS
      if (f.ghostShown) {
        poseAt(best!, at, this.ghost)
        this.ghost.s = mod(c.start + this.ghost.s, track.model.length)
      }
      f.delta = f.over ? this.endGap : best && a.prog > 0 ? a.time - timeAt(best, a.prog) : NaN
    } else {
      const rival = this.rival
      f.running = t.running
      f.lapTime = t.lapTime
      f.valid = t.valid
      f.passed = t.passed
      f.ghostShown = t.running && rival != null
      if (f.ghostShown) poseAt(rival!, Math.max(0, t.lapTime - late), this.ghost)
      f.delta = rival && t.running && t.prog > 0 ? t.lapTime - timeAt(rival, t.prog) : NaN
    }
    if (f.ghostShown) {
      const g = samplePath(track.model, this.ghost.s, this.at)
      f.ghostX = g.x - Math.cos(g.yaw) * this.ghost.lat
      f.ghostZ = g.z + Math.sin(g.yaw) * this.ghost.lat
    }
    const p = samplePath(track.model, this.drawn.s, this.at)
    const away = Math.abs(wrapAngle(this.drawn.yaw - p.yaw)) > 1.9 && this.drawn.v > 3
    this.wrongFor = away ? this.wrongFor + dt : 0
    f.wrongWay = this.wrongFor > WRONG_WAY_S
    f.coach = this.advise(dt)
    f.brake = this.ctl.brake
    f.throttle = this.ctl.throttle
    view.coachNow(f.coach)
    view.render(this.drawn, f.ghostShown ? this.ghost : null, dt)
    if (this.phase === 'run') audio.update(this.drawn, dt)
    on.hud(f)
  }
}
