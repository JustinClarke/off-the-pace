// A small circular track and a car that follows orders, so the lap flow can be tested without the real physics or a picture.
import { samplePath, buildTrack, newPathPoint } from '../../../replay/onboard/track'
import type { TrackData } from '../../../replay/core/types'
import { STEP, type Action, type CarPhysics, type Coach, type CoachCorner, type CoachNow, type Controls, type CornerNote, type InputSource, type LoadedTrack } from '../../core/types'
import { makeTrace, type Trace } from '../../core/trace'
import { newCar } from '../loop'

export const L = 1200
const N = 400

export function ring(): LoadedTrack {
  const R = L / Math.PI / 2
  const centerline: number[] = []
  for (let i = 0; i < N; i++) {
    const a = (-i / N) * Math.PI * 2
    centerline.push(Math.cos(a) * R, Math.sin(a) * R, 0)
  }
  const track: TrackData = { centerline, lengthM: L, rotationDeg: 0, corners: [{ number: 1, letter: '', s: 600, x: 0, y: 0 }], pitLane: null, sectorS: [400, 800], drsZones: [] }
  const widths = { left: Array(N).fill(6), right: Array(N).fill(6) }
  const file = { schema: 1, raceId: '2000_1', name: 'Ring', circuit: 'Ring', season: 2000, track, widths, widthSource: 'estimated' as const, racingLine: Array(N).fill(0), ghosts: [] }
  return { file, model: buildTrack(track, widths) }
}

/** 24 s a lap at a steady 50 m/s. */
export const steady = (v = 50): Trace => {
  const n = Math.ceil((L / v) * 10) + 2
  const c = <T,>(x: T) => Array<T>(n).fill(x)
  return makeTrace({ hz: 10, timeS: L / v, s: Array.from({ length: n }, (_, i) => (i * v) / 10), lat: c(0), v: c(v), throttle: c(1), brake: c(0 as const), gear: c(5), drs: c(0 as const) }, L)
}

/** Speed is throttle x 100 m/s, exactly; brake makes it go backwards; steer is the metres off the middle x 20. */
export function puppet(t: LoadedTrack) {
  const car = newCar()
  const p = newPathPoint()
  let steps = 0
  const shifts = { up: 0 }
  let hit = { step: -1, v: 0 }
  const place = () => {
    samplePath(t.model, car.s, p)
    car.x = p.x; car.y = p.y; car.z = p.z; car.yaw = p.yaw
    const w = Math.abs(car.lat) > 8 ? 'verge' : 'road'
    car.wheels.fill(w)
  }
  const physics: CarPhysics = {
    car,
    reset(s, lat, v) { car.s = ((s % L) + L) % L; car.lat = lat; car.v = v; place() },
    step(c: Controls) {
      steps++
      car.hit = steps === hit.step ? hit.v : 0
      if (c.shiftUp) shifts.up++
      car.v = c.brake > 0 ? -c.brake * 50 : c.throttle * 100
      car.lat = c.steer * 20
      car.s = (car.s + car.v * STEP + L) % L
      place()
    },
    setAssists() {},
  }
  return { physics, car, shifts, hitOn(step: number, v: number) { hit = { step, v } }, get steps() { return steps } }
}

export function hands() {
  const c: Controls = { steer: 0, throttle: 0.5, brake: 0, drs: false, shiftUp: false, shiftDown: false }
  let actions: Action[] = []
  const log: string[] = []
  const rumbles: [number, number][] = []
  const input: InputSource = {
    poll() { log.push('poll'); return c },
    takeActions() { const a = actions; actions = []; return a },
    device: () => ({ kind: 'pad', label: 'Test', family: 'playstation' }),
    onDevice: () => () => {},
    rumble(a, b) { rumbles.push([a, b]) },
    configure() {}, dispose() {}, forget() { log.push('forget') },
  }
  return { c, input, log, rumbles, press: (...a: Action[]) => { actions.push(...a) } }
}

export const corner = (apex: number, more: Partial<CoachCorner> = {}): CoachCorner => ({ label: 'Turn 1', side: 'right', brakeFrom: apex - 100, turnIn: apex - 30, apex, fullFrom: apex + 60, speed: 30, gear: 3, brakePeak: 0.8, ...more })

/** Plays the phases of one corner at fixed places on the ring, wavering on the way in as real advice may. Its note comes `after` metres past the apex. */
export function scripted(apex = 600, after = 80): Coach & { resets: number } {
  const c = corner(apex)
  const n = 400
  const flat = (v: number) => new Float32Array(n).fill(v)
  const now: CoachNow = { phase: 'flat', corner: c, brakeInM: 0, brakeInS: 0, brake: 0, throttle: 1, target: 30, over: 0 }
  let note: CornerNote | null = null
  let was = NaN
  const coach = {
    resets: 0, now, plan: { n, step: L / n, lat: flat(0), v: flat(30), brake: flat(0), throttle: flat(1), corners: [c] },
    update(car: { s: number }) {
      const d = ((car.s - apex + L * 1.5) % L) - L / 2
      now.phase = d < -180 ? 'flat' : d < -100 ? (d > -112 && d < -108 ? 'brake' : 'ready') : d < -40 ? 'brake' : d < -20 ? 'ease' : d < 0 ? 'turn' : d < 60 ? 'power' : 'flat'
      if (was < after && d >= after && d < after + 50) note = { corner: c, kind: 'good', brakeM: 2, apexKmh: 1, powerM: 3 }
      was = d
      return now
    },
    takeNote() { const x = note; note = null; return x },
    reset() { coach.resets++; was = NaN },
  }
  return coach
}
