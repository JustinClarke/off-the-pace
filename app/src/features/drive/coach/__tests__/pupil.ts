// A player who knows nothing but the coach: their feet follow CoachNow, late and roughly. Hands follow the plan's line.
import { STEP, type Assists, type CoachNow, type CoachPhase, type CornerNote, type LoadedTrack } from '../../core/types'
import { createCar, SPEC } from '../../physics'
import { driver, plan as follow } from '../../physics/__tests__/autopilot'
import { sampleArray } from '../../../replay/onboard/track'
import { createCoach } from '../index'

export interface Pupil {
  /** Seconds from the screen to the foot. */
  delay?: number
  /** Pedal steps between nothing and all of it. */
  steps?: number
  /** Spread of the foot, share of the pedal. */
  shake?: number
  seed?: number
  /** Metres right of the plan's line they drive. */
  off?: number
  /** Arrives this much too fast or slow: speed is forced at the start of every braking zone. */
  arrive?: number
  /** Seconds before (-) or after (+) the cue they always brake. */
  late?: number
  assists?: Assists
  drs?: boolean
}
export interface Outing {
  time: number
  offS: number
  offs: number
  hits: number
  /** Phase changes in the lap, and the shortest any phase lasted. */
  changes: number
  shortest: number
  /** Times a phase came straight back within a second: A, B, A. */
  flicker: number
  /** Most km/h over what the car itself could do. */
  over: number
  why: string[]
  /** Stops with at least 1.5 s off the brakes before them, and those of them announced by 'ready' for 0.3 s or more. */
  stops: number
  warned: number
  unwarned: string[]
  /** Phases under a quarter of a second, as "was>this>next". */
  brief: string[]
  back: string[]
  notes: CornerNote[]
  log: { s: number; t: number; v: number; phase: CoachPhase; b: number; p: number; inS: number; inM: number; label: string; lat: number; line: number; pv: number; pb: number; pp: number; k: number; over: number; sf: number; sr: number }[]
  slipS: number
}

export function drivePupil(t: LoadedTrack, o: Pupil = {}, log = false): Outing {
  const { delay = 0.2, steps = 5, shake = 0.08, off = 0, arrive = 1, late = 0 } = o
  const m = t.model
  const coach = createCoach(t)
  const line = Float64Array.from(coach.plan.lat, (x) => x + off)
  const path = follow(m, line, SPEC, 0.9)
  const phys = createCar(t, o.assists)
  const { car } = phys
  const hands = driver(phys, path, SPEC)
  const c = hands.controls
  const DT = 4 * STEP
  let seed = (o.seed ?? 1) * 7919 + 13
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647
  const lag = Math.max(1, Math.round((delay + Math.max(0, late)) / DT))
  const past = Array.from({ length: lag }, () => ({ b: 0, p: 1 }))
  // From the fastest place: a straight, wherever the line is.
  let i0 = 0
  coach.plan.v.forEach((x, i) => { if (x > coach.plan.v[i0] + 0.5) i0 = i })
  const from = Math.max(0, i0 * coach.plan.step - 150)
  phys.reset(from, sampleArray(m, line, from), sampleArray(m, coach.plan.v, from) * 0.9)
  const out: Outing = { time: NaN, offS: 0, offs: 0, hits: 0, changes: 0, shortest: Infinity, flicker: 0, over: 0, why: [], stops: 0, warned: 0, unwarned: [], brief: [], back: [], notes: [], log: [], slipS: 0 }
  let last = car.s
  let t0 = -1
  let time = 0
  let phase: CoachPhase = 'flat'
  let since = 0
  let before: CoachPhase = 'flat'
  let freed = 0
  let readyS = 0
  let wasOff = false
  let errB = 0
  let errP = 0
  let foot = 0
  let gas = 1
  let shoved = ''
  // Coarse, but someone told "a little" does not press nothing.
  const round = (x: number) => (x > 0.06 ? Math.max(1, Math.round(x * steps)) / steps : 0)
  for (let f = 0; time < 400; f++) {
    const now: Readonly<CoachNow> = coach.update(car, DT)
    const early = late < 0 && now.brakeInS < -late
    const stop = (p: CoachPhase) => p === 'brake' || p === 'ease'
    if (now.phase === 'ready') readyS += DT
    if (stop(now.phase)) {
      if (!stop(phase) && time - freed >= 1.5 && t0 >= 0) {
        out.stops++
        if (readyS >= 0.3) out.warned++
        else out.unwarned.push(`${now.corner?.label} ${phase} ${(time - freed).toFixed(1)}s`)
      }
      freed = time
      readyS = 0
    }
    if (now.phase !== phase) {
      if (t0 >= 0) {
        out.changes++
        out.shortest = Math.min(out.shortest, time - since)
        if (time - since < 0.24) out.brief.push(`${before}>${phase}>${now.phase} ${car.s.toFixed(0)}`)
        if (now.phase === before && time - since < 1) {
          out.flicker++
          out.back.push(`${before}>${phase} ${car.s.toFixed(0)}`)
        }
      }
      before = phase
      phase = now.phase
      since = time
      errB = (rnd() * 2 - 1) * shake
      errP = (rnd() * 2 - 1) * shake
      if (arrive !== 1 && phase === 'ready' && now.corner && shoved !== now.corner.label && now.brakeInS < 3) {
        shoved = now.corner.label
        phys.reset(car.s, car.lat, car.v * arrive)
      }
    }
    if (now.phase === 'power' || now.phase === 'turn') shoved = ''
    const braking = now.phase === 'brake' || now.phase === 'ease'
    const q = past[f % lag]
    const wantB = q.b
    const wantP = q.p
    q.b = early ? 0.6 : braking ? Math.max(0, round(now.brake + (now.brake > 0.05 ? errB : 0))) : 0
    q.p = early || braking ? 0 : now.phase === 'flat' || now.phase === 'ready' ? 1 : Math.max(0, round(now.throttle + errP))
    // A foot takes a tenth of a second to travel.
    foot += Math.max(-DT / 0.08, Math.min(DT / 0.08, wantB - foot))
    gas += Math.max(-DT / 0.08, Math.min(DT / 0.08, wantP - gas))
    hands.act()
    c.brake = foot
    c.throttle = gas
    c.drs = !!o.drs && car.drsAllowed && gas > 0.9
    if (t0 >= 0) out.over = Math.max(out.over, now.over * 3.6)
    if (log && f % 6 === 0) out.log.push({ s: car.s, t: t0 >= 0 ? time - t0 : -1, v: car.v * 3.6, phase: now.phase, b: now.brake, p: now.throttle, inS: now.brakeInS, inM: now.brakeInM, label: now.corner?.label ?? '', lat: car.lat, line: sampleArray(m, line, car.s), pv: sampleArray(m, coach.plan.v, car.s) * 3.6, pb: sampleArray(m, coach.plan.brake, car.s), pp: sampleArray(m, coach.plan.throttle, car.s), k: sampleArray(m, m.k, car.s), over: now.over * 3.6, sf: car.slipFront, sr: car.slipRear })
    const note = coach.takeNote()
    if (note && t0 >= 0) out.notes.push({ ...note })
    for (let k = 0; k < 4; k++) {
      phys.step(c)
      time += STEP
      if (car.s < last - m.length / 2) {
        if (t0 >= 0) {
          out.time = time - t0
          return out
        }
        t0 = time
      }
      last = car.s
      if (car.hit > 1 && t0 >= 0) out.hits++
      if (car.slipRear > 1.2 && t0 >= 0) out.slipS += STEP
    }
    const gone = car.wheels.filter((w) => w === 'verge').length >= 3
    if (gone && t0 >= 0) out.offS += DT
    if (gone && !wasOff && t0 >= 0) {
      out.offs++
      out.why.push(`off at ${car.s.toFixed(0)} (${now.corner?.label}) lat ${car.lat.toFixed(1)} ${(car.v * 3.6).toFixed(0)} km/h, ${now.phase}`)
    }
    wasOff = gone
    if (car.v < 2 && time > 3) {
      out.why.push(`stopped at ${car.s.toFixed(0)}`)
      return out
    }
  }
  return out
}
