// A headless driver for tests: a line, a speed profile from the car's own limits, and hands on the real Controls at 60 Hz.
import { readFileSync, existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { blurClosed, clamp, mod, wrapAngle } from '../../../replay/onboard/math'
import { buildTrack, newPathPoint, samplePath, sampleArray, type TrackModel } from '../../../replay/onboard/track'
import { streetOf } from '../../core/street'
import { STEP, type CarPhysics, type Controls, type DriveTrackFile, type GhostFile, type LoadedTrack } from '../../core/types'
import type { CarSpec } from '../spec'

const DATA = resolve(__dirname, '../../../../../public/data')

/** The drive export when it is there, else the replay's track with its assumed 6 m each side. */
export function loadSuzuka(): { t: LoadedTrack; ghost: GhostFile | null; line: Float64Array; real: boolean } {
  const file = `${DATA}/drive/2023_16/track.json`
  if (existsSync(file)) {
    const f = JSON.parse(readFileSync(file, 'utf8')) as DriveTrackFile
    const model = buildTrack(f.track, f.widths)
    const g = `${DATA}/drive/2023_16/ghost/VER.json`
    const line = Float64Array.from({ length: model.n }, (_, i) => {
      const u = (i / model.n) * f.racingLine.length
      const a = Math.floor(u)
      const b = (a + 1) % f.racingLine.length
      return f.racingLine[a] + (f.racingLine[b] - f.racingLine[a]) * (u - a)
    })
    return { t: { file: f, model }, ghost: existsSync(g) ? (JSON.parse(readFileSync(g, 'utf8')) as GhostFile) : null, line, real: true }
  }
  const race = JSON.parse(readFileSync(`${DATA}/replay/2023_16/race.json`, 'utf8'))
  const model = buildTrack(race.track)
  return { t: { file: { track: race.track } as DriveTrackFile, model }, ghost: null, line: new Float64Array(model.n), real: false }
}

/** Any exported track, by race id. Only where the drive export exists. */
export function loadTrack(raceId: string): LoadedTrack {
  const f = JSON.parse(readFileSync(`${DATA}/drive/${raceId}/track.json`, 'utf8')) as DriveTrackFile
  return { file: f, model: buildTrack(f.track, f.widths, streetOf(raceId)) }
}
export const hasTrack = (raceId: string) => existsSync(`${DATA}/drive/${raceId}/track.json`)

export const idle = (): Controls => ({ steer: 0, throttle: 0, brake: 0, drs: false, shiftUp: false, shiftDown: false })

/** Sideways m/s2 the car can hold at speed v: the weaker axle, with load sensitivity. */
export function steadyGrip(spec: CarSpec, v: number): number {
  const load = spec.mass * 9.81 + 0.5 * spec.rho * spec.downArea * v * v
  return (Math.min(spec.gripFront, spec.gripRear) * load * (load / 4 / spec.refLoad) ** -spec.loadSense) / spec.mass
}
/** Slip, as a share of the peak, that gives a share x of the peak force. */
const inverseCurve = (spec: CarSpec, x: number) => Math.tan(Math.asin(x) / spec.shape) / Math.tan(Math.PI / 2 / spec.shape)

export interface Plan { n: number; step: number; x: Float64Array; z: Float64Array; yaw: Float64Array; k: Float64Array; v: Float64Array; lat: Float64Array }

/** Speeds a careful driver would aim for. `use` = share of the car's steady grip they dare to use. */
export function plan(m: TrackModel, line: Float64Array, spec: CarSpec, use: number): Plan {
  const n = m.n
  const lat = blurClosed(line, m.step, 2)
  const x = new Float64Array(n)
  const z = new Float64Array(n)
  const q = newPathPoint()
  for (let i = 0; i < n; i++) {
    samplePath(m, i * m.step, q)
    x[i] = q.x - Math.cos(q.yaw) * lat[i]
    z[i] = q.z + Math.sin(q.yaw) * lat[i]
  }
  const yaw = new Float64Array(n)
  const seg = new Float64Array(n)
  for (let i = 0; i < n; i++) {
    const a = mod(i - 1, n)
    const b = (i + 1) % n
    yaw[i] = Math.atan2(x[b] - x[a], z[b] - z[a])
    seg[i] = Math.hypot(x[b] - x[i], z[b] - z[i])
  }
  const k = blurClosed(yaw.map((_, i) => wrapAngle(yaw[(i + 1) % n] - yaw[mod(i - 1, n)]) / (seg[i] + seg[mod(i - 1, n)])), m.step, 6)
  const grip = (v: number) => use * steadyGrip(spec, v)
  const drag = (v: number) => (0.5 * spec.rho * spec.dragArea * v * v) / spec.mass
  const v = Float64Array.from(k, (c) => {
    let s = 95
    for (let j = 0; j < 40; j++) s = Math.min(95, 0.5 * s + 0.5 * Math.sqrt(grip(s) / Math.max(1e-5, Math.abs(c))))
    return s
  })
  for (let pass = 0; pass < 2; pass++) {
    for (let i = n - 1; i >= 0; i--) {
      const b = v[(i + 1) % n]
      const g = grip(b)
      const side = Math.min(1, (b * b * Math.abs(k[i])) / g)
      const a = Math.min((0.9 * spec.brakeForce) / spec.mass, 0.92 * g * Math.sqrt(1 - side * side)) + drag(b) + 9.81 * m.slope[i]
      v[i] = Math.min(v[i], Math.sqrt(b * b + 2 * Math.max(1, a) * seg[i]))
    }
  }
  return { n, step: m.step, x, z, yaw, k, v, lat }
}

export interface Driver { controls: Controls; act(): void }

/** `feel`: ease off either pedal when a tyre starts to go, as a person without aids must. */
export function driver(phys: CarPhysics, p: Plan, spec: CarSpec, feel = false): Driver {
  let ease = 1
  const c = idle()
  const { car } = phys
  const at = (a: Float64Array, s: number) => {
    const u = mod(s / p.step, p.n)
    const i = Math.floor(u) % p.n
    return a[i] + (a[(i + 1) % p.n] - a[i]) * (u - Math.floor(u))
  }
  return {
    controls: c,
    act() {
      const v = Math.max(3, car.v)
      const ahead = car.s + v * 0.06
      const i = Math.floor(mod(car.s / p.step, p.n)) % p.n
      const off = car.lat - at(p.lat, car.s) // + = right of the line
      const head = wrapAngle(car.yaw + Math.atan2(-car.vLat, v) - p.yaw[i]) // + = moving left of the line
      const k = at(p.k, ahead)
      // Sideways push wanted: the bend, plus a pull back to the line. Then the front slip that gives it. + = left.
      const push = v * v * k + 7 * clamp(off, -2, 2) - 5 * clamp(v * head, -6, 6)
      const most = steadyGrip(spec, v)
      const slip = spec.peakFront * inverseCurve(spec, clamp(push / most, -0.995, 0.995))
      const going = Math.atan((-car.vLat + spec.toFront * car.yawRate) / v)
      c.steer = clamp(-(going + slip) / spec.lock, -1, 1)
      const target = at(p.v, car.s + v * 0.03)
      const next = at(p.v, car.s + v * 0.13)
      const err = target - car.v
      const slowing = (target - next) / 0.1
      const pull = err * 5 - slowing
      if (pull < -6) {
        c.brake = clamp((-pull - 4) / 42, 0, 1)
        c.throttle = 0
      } else {
        c.brake = 0
        c.throttle = clamp(0.35 + pull * 0.12, 0, 1)
      }
      if (feel) {
        const over = Math.max(car.slipFront, car.slipRear) > 0.9
        ease = clamp(ease + (over ? -0.12 : 0.03), 0.15, 1)
        c.brake *= ease
        c.throttle *= ease
      }
      c.drs = car.drsAllowed && c.throttle > 0.9
    },
  }
}

export interface LapResult { time: number; clean: boolean; off: number; hits: number; maxSlip: number; v: Float64Array; lat: Float64Array; throttle: Float64Array; brake: Float64Array; why: string }

/** One flying lap after a run-in and `warm` whole laps, driven at 60 Hz. Traces are per metre of centreline. */
export function lap(phys: CarPhysics, m: TrackModel, p: Plan, spec: CarSpec, drs = true, feel = false, warm = 0): LapResult {
  const L = m.length
  const N = Math.floor(L)
  const d = driver(phys, p, spec, feel)
  const { car } = phys
  const start = L - 700
  phys.reset(start, sampleArray(m, p.lat, start), sampleArray(m, p.v, start) * 0.97)
  const out: LapResult = { time: NaN, clean: true, off: 0, hits: 0, maxSlip: 0, v: new Float64Array(N), lat: new Float64Array(N), throttle: new Float64Array(N), brake: new Float64Array(N), why: '' }
  let t0 = -1
  let last = car.s
  const most = 240 * 200 * (warm + 1)
  let left = warm
  for (let i = 0; i < most; i++) {
    if (i % 4 === 0) {
      d.act()
      if (!drs) d.controls.drs = false
    }
    phys.step(d.controls)
    const s = car.s
    if (s < last - L / 2) {
      const cross = (i + 1 - s / Math.max(0.1, s + L - last)) * STEP
      if (t0 >= 0) {
        out.time = cross - t0
        return out
      }
      if (left-- <= 0) t0 = cross
    }
    last = s
    if (t0 >= 0) {
      const j = Math.min(N - 1, Math.floor(s))
      out.v[j] = car.v
      out.lat[j] = car.lat
      out.throttle[j] = car.throttle
      out.brake[j] = car.brake
      if (car.wheels.filter((w) => w === 'verge').length >= 3) {
        out.off += STEP
        if (!out.why) out.why = `off at ${s.toFixed(0)} m, lat ${car.lat.toFixed(1)}, ${(car.v * 3.6).toFixed(0)} km/h`
      }
      if (car.hit > 0) out.hits++
      out.maxSlip = Math.max(out.maxSlip, car.slipRear)
    }
    if (car.v < 3 && i > 480) {
      out.why += ` stopped at ${s.toFixed(0)}`
      break
    }
  }
  out.clean = false
  return out
}

/**
 * The smoothest line between the road edges (least bending, by relaxation on 8 m nodes): where a fast driver would go.
 * The export's racing line is a median of positions sampled 4 times a second, good for "which side", too wobbly to set speeds from.
 */
export function smoothLine(m: TrackModel, margin = 1.15): Float64Array {
  const q = newPathPoint()
  let lat = new Float64Array(0)
  for (const size of [32, 16, 8, 4]) {
    const n = Math.round(m.length / size)
    const g = m.length / n
    const cx = new Float64Array(n)
    const cz = new Float64Array(n)
    const nx = new Float64Array(n)
    const nz = new Float64Array(n)
    const lo = new Float64Array(n)
    const hi = new Float64Array(n)
    const next = new Float64Array(n)
    for (let i = 0; i < n; i++) {
      samplePath(m, i * g, q)
      cx[i] = q.x
      cz[i] = q.z
      nx[i] = -Math.cos(q.yaw)
      nz[i] = Math.sin(q.yaw)
      lo[i] = margin - sampleArray(m, m.halfL, i * g)
      hi[i] = sampleArray(m, m.halfR, i * g) - margin
      if (lat.length) {
        const u = (i / n) * lat.length
        const a = Math.floor(u)
        next[i] = lat[a] + (lat[(a + 1) % lat.length] - lat[a]) * (u - a)
      }
    }
    lat = next
    const X = (i: number) => cx[i] + nx[i] * lat[i]
    const Z = (i: number) => cz[i] + nz[i] * lat[i]
    // Bend = how far each point sits off the straight between its neighbours, measured across the LINE. Measuring the whole
    // offset would also punish uneven spacing, which the centreline's own kinks force on the nodes.
    const w = new Float64Array(n)
    const ux = new Float64Array(n)
    const uz = new Float64Array(n)
    const own = new Float64Array(n)
    const bend = (i: number) => {
      const a = (i + n - 1) % n
      const b = (i + 1) % n
      return (X(a) * ra[i] + X(b) * rb[i] - X(i)) * ux[i] + (Z(a) * ra[i] + Z(b) * rb[i] - Z(i)) * uz[i]
    }
    const ra = new Float64Array(n)
    const rb = new Float64Array(n)
    for (let it = 0; it < 2000; it++) {
      if (it % 50 === 0) {
        for (let i = 0; i < n; i++) {
          const a = (i + n - 1) % n
          const b = (i + 1) % n
          const la = Math.hypot(X(i) - X(a), Z(i) - Z(a))
          const lb = Math.hypot(X(b) - X(i), Z(b) - Z(i))
          const l = Math.hypot(X(b) - X(a), Z(b) - Z(a))
          ux[i] = -(Z(b) - Z(a)) / l
          uz[i] = (X(b) - X(a)) / l
          ra[i] = lb / (la + lb)
          rb[i] = la / (la + lb)
          // curvature = 2 * bend / (la * lb), squared and times the length it covers.
          w[i] = ((g * g) / (la * lb)) ** 2 * ((la + lb) / 2 / g)
        }
        for (let i = 0; i < n; i++) own[i] = nx[i] * ux[i] + nz[i] * uz[i]
      }
      for (let i = 0; i < n; i++) {
        const a = (i + n - 1) % n
        const b = (i + 1) % n
        // How much this node's sideways step changes the bend at itself and at both neighbours.
        const ca = rb[a] * (nx[i] * ux[a] + nz[i] * uz[a])
        const cb = ra[b] * (nx[i] * ux[b] + nz[i] * uz[b])
        const grad = w[a] * ca * bend(a) - w[i] * own[i] * bend(i) + w[b] * cb * bend(b)
        const stiff = w[a] * ca * ca + w[i] * own[i] * own[i] + w[b] * cb * cb
        lat[i] = clamp(lat[i] - (1.4 * grad) / stiff, lo[i], hi[i])
      }
    }
  }
  return Float64Array.from({ length: m.n }, (_, i) => {
    const u = (i / m.n) * lat.length
    const a = Math.floor(u)
    return lat[a] + (lat[(a + 1) % lat.length] - lat[a]) * (u - a)
  })
}
