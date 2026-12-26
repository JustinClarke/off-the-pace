// Turns sampled telemetry into where every car is, smoothly.
import type { CarSample, PosSample, ReplayEngine } from '../core/types'
import { LocalFit, clamp, damp, lerp, mod, smoothstep, wrapAngle, type Motion } from './math'
import { ROAD_HALF, newPathPoint, samplePath, samplePit, type PathPoint, type TrackModel } from './track'

export const WHEELBASE = 3.6
/** Seconds of samples each side of now that shape the motion. */
const H = 1.25
const LOAD_RANGE = 500

export interface CarState {
  /** Unique among the cars shown. */
  code: string
  /** Whose data it is. The same as `code`, unless one driver is shown twice. */
  driver: string
  index: number
  /** False when the data has no car here: it is simply not drawn. */
  active: boolean
  /** Total metres since the start line at lights out. */
  dist: number
  v: number
  /** Forward acceleration, m/s2. */
  a: number
  /** Sideways acceleration, m/s2, + = turning left. */
  aLat: number
  /** Signed metres right of the racing line. */
  lat: number
  latTarget: number
  /** 0 = on the track, 1 = in the pit lane. */
  pit: number
  /** 0..1, how far the car has pulled over to its box. */
  box: number
  x: number
  y: number
  z: number
  yaw: number
  slope: number
  k: number
  steer: number
  spin: number
  brake: boolean
  drsOpen: number
}

export function newCarState(code: string, index: number, driver = code): CarState {
  return {
    code, driver, index, active: false, dist: 0, v: 0, a: 0, aLat: 0, lat: 0, latTarget: 0, pit: 0, box: 0, x: 0, y: 0, z: 0, yaw: 0,
    slope: 0, k: 0, steer: 0, spin: 0, brake: false, drsOpen: 0,
  }
}

const pathA = newPathPoint()
const pathB = newPathPoint()

/** World pose at `dist` metres, `lat` metres right of the line, blended `pit` of the way into the pit lane. */
export function place(m: TrackModel, dist: number, lat: number, pit: number, box: number, out: PathPoint): PathPoint {
  samplePath(m, dist, pathA)
  out.x = pathA.x - Math.cos(pathA.yaw) * lat
  out.z = pathA.z + Math.sin(pathA.yaw) * lat
  out.y = pathA.y
  out.yaw = pathA.yaw
  out.slope = pathA.slope
  out.k = pathA.k
  if (pit > 0.001 && m.pit) {
    samplePit(m, dist, pathB)
    const off = box * 4.2 * m.pit.side
    out.x = lerp(out.x, pathB.x - Math.cos(pathB.yaw) * off, pit)
    out.y = lerp(out.y, pathB.y, pit)
    out.z = lerp(out.z, pathB.z + Math.sin(pathB.yaw) * off, pit)
    out.yaw += wrapAngle(pathB.yaw - out.yaw) * pit
    out.slope = lerp(out.slope, pathB.slope, pit)
    out.k = lerp(out.k, pathB.k, pit)
  }
  return out
}

/** Which moment of the race a car is showing. By default every car shares the clock's time. */
export type CarTime = (code: string, t: number) => number

/** One car to show. With a `lane` it keeps to that many metres right of the line, whatever x and y say. */
export interface Entry { key: string; driver: string; lane?: number }

export class Field {
  readonly cars: CarState[]
  private readonly byCode = new Map<string, CarState>()
  private readonly fit = new LocalFit(H)
  private readonly latFit = new LocalFit(2.2, 0)
  private readonly m: Motion = { p: 0, v: 0, a: 0 }
  private readonly ps: PosSample = { x: 0, y: 0, progress: 0, lap: 0, s: 0, inPit: false, stopped: false, interpolated: false }
  private readonly cs: CarSample = { t: 0, speed: null, rpm: null, throttle: null, brake: null, gear: null, drs: null }
  private readonly pp = newPathPoint()
  /** Which side a pair of cars settled on while close: -1, 1, or 0 when apart. */
  private readonly side: Int8Array
  private readonly requested = new Set<string>()
  private readonly loaded = new Set<string>()
  private readonly grid: Float32Array
  /** Where each car stood at lights out. The start line can be 300 m past the finish line. */
  private readonly from: Float32Array
  private fresh = true
  private readonly hz: number
  private readonly t0: number

  constructor(
    private readonly engine: ReplayEngine,
    readonly track: TrackModel,
    private readonly onLoad: () => void = () => undefined,
    private readonly timeOf: CarTime = (_code, t) => t,
    private readonly entries: Entry[] = engine.race.positions.drivers.map((code) => ({ key: code, driver: code })),
  ) {
    this.cars = entries.map((e, i) => newCarState(e.key, i, e.driver))
    for (const c of this.cars) this.byCode.set(c.code, c)
    this.side = new Int8Array(this.cars.length ** 2)
    this.hz = engine.race.positions.hz
    this.t0 = engine.race.tStart
    this.from = new Float32Array(this.cars.length)
    this.grid = this.gridSides()
  }

  get(code: string): CarState | undefined {
    return this.byCode.get(code)
  }

  /** Forget eased state after a seek, so nothing glides in from where it used to be. */
  reset() {
    this.fresh = true
    this.side.fill(0)
  }

  /** @param code a driver, not a key: two laps of one driver share a file. */
  load(code: string) {
    if (this.requested.has(code)) return
    this.requested.add(code)
    this.engine.loadCar(code).then(
      () => {
        this.loaded.add(code)
        this.onLoad()
      },
      () => undefined, // No car file: the car still drives, without brake light or DRS.
    )
  }

  /**
   * Grid slots alternate left and right. x and y vote on which side the odd slots are; the even spread is drawn,
   * because a two metre error would otherwise put cars nose to tail.
   */
  private gridSides(): Float32Array {
    const out = new Float32Array(this.cars.length)
    let vote = 0
    for (const c of this.cars) {
      const g = this.engine.race.drivers.find((d) => d.code === c.driver)?.grid
      const p = this.engine.pos(c.driver, -1, this.ps)
      if (!g || !p || p.inPit) continue
      const odd = g % 2 ? 1 : -1
      this.from[c.index] = p.progress * this.track.length
      vote += odd * clamp(this.lateral(p), -6, 6)
      out[c.index] = odd * 2.8
    }
    if (vote < 0) for (let i = 0; i < out.length; i++) out[i] *= -1
    return out
  }

  private lateral(p: PosSample): number {
    const m = this.track
    samplePath(m, p.progress * m.length, this.pp)
    const dx = p.x - m.ox - this.pp.x
    const dz = -(p.y - m.oz) - this.pp.z
    return -Math.cos(this.pp.yaw) * dx + Math.sin(this.pp.yaw) * dz
  }

  /** Fill in one car from its samples around time t. Depends on nothing but (car, t). */
  private readCar(c: CarState, t: number) {
    const { engine, hz, t0, track } = this
    // Not in the data at this instant: not on the road. A retired car vanishes rather than coasting on.
    if (!engine.pos(c.driver, t, this.ps)) {
      c.active = false
      return
    }
    const centre = Math.round((t - t0) * hz)
    const useSpeed = this.loaded.has(c.driver)
    let ref = NaN
    let pit = 0
    let pitW = 0
    let stop = 0
    let stopW = 0
    this.fit.begin()
    this.latFit.begin()
    // Sideways and pull-over moves look further than the motion fit: they should be lazier than the car.
    const wide = Math.ceil(2.2 * hz)
    for (let q = -wide; q <= wide; q++) {
      const i = centre + q
      if (i < 0) continue
      const tk = t0 + i / hz
      const dt = tk - t
      const p = engine.pos(c.driver, tk, this.ps)
      if (!p) continue
      const d = p.progress * track.length
      if (Number.isNaN(ref)) ref = d
      const w = Math.max(0, 1 - (dt / 2.2) ** 2) ** 2
      stopW += w
      if (p.inPit) {
        if (p.stopped) stop += w
      } else this.latFit.add(dt, clamp(this.lateral(p), -8, 8), null)
      const w2 = Math.max(0, 1 - (dt / 1.1) ** 2) ** 2
      pitW += w2
      if (p.inPit) pit += w2
      if (dt > -H && dt < H) {
        const s = useSpeed ? engine.car(c.driver, tk, this.cs) : null
        this.fit.add(dt, d - ref, s && s.speed !== null ? s.speed / 3.6 : null)
      }
    }
    c.active = this.fit.solve(this.m)
    if (!c.active) return
    c.dist = ref + this.m.p
    c.v = Math.max(0, this.m.v)
    c.a = clamp(this.m.a, -60, 30)
    c.pit = track.pit && pitW > 0 ? smoothstep(0, 1, pit / pitW) : 0
    c.box = stopW > 0 ? smoothstep(0.05, 0.7, stop / stopW) : 0

    const lane = this.entries[c.index].lane
    let lat = 0
    if (this.latFit.solve(this.m)) lat = this.m.p
    // x, y are good to a metre or two, so only the part of the offset beyond that is shown.
    lat = clamp(Math.sign(lat) * Math.max(0, Math.abs(lat) - 1), -3.4, 3.4)
    c.latTarget = lane ?? lerp(this.grid[c.index], lat, smoothstep(15, 230, c.dist - this.from[c.index]))

    const s = engine.car(c.driver, t, this.cs)
    c.brake = s?.brake === true
    const open = s?.drs === 2 ? 1 : 0
    c.drsOpen = this.fresh ? open : c.drsOpen + clamp(open - c.drsOpen, -0.12, 0.12)
  }

  /** Move every car to clock time t. `dt` is race seconds since the last call, `real` wall seconds. */
  update(t: number, dt: number, real: number, driver: string) {
    const { cars, track, side } = this
    const n = cars.length
    const focus = this.byCode.get(driver)
    if (focus) this.load(focus.driver)
    for (const c of cars) this.readCar(c, this.timeOf(c.code, t))
    if (focus?.active) for (const c of cars) if (c.active && Math.abs(c.dist - focus.dist) < LOAD_RANGE) this.load(c.driver)

    // Ease cars apart where the data has them inside each other.
    for (let i = 0; i < n; i++) {
      const a = cars[i]
      if (!a.active) continue
      for (let j = i + 1; j < n; j++) {
        const b = cars[j]
        const id = i * n + j
        if (this.entries[i].lane !== undefined && this.entries[j].lane !== undefined) continue
        // Lapped cars share a place on the road but not a distance.
        const gap = mod(a.dist - b.dist, track.length)
        const ds = Math.min(gap, track.length - gap)
        if (!b.active || ds > 16 || Math.abs(a.pit - b.pit) > 0.5) {
          side[id] = 0
          continue
        }
        const dl = a.latTarget - b.latTarget
        if (side[id] === 0) side[id] = Math.abs(dl) > 0.05 ? (dl > 0 ? 1 : -1) : i % 2 ? 1 : -1
        const need = 2.7 * smoothstep(15, 6.2, ds)
        const have = dl * side[id]
        if (have < need) {
          const push = ((need - have) / 2) * side[id]
          a.latTarget += push
          b.latTarget -= push
        }
      }
    }

    const lim = ROAD_HALF - 1.2
    for (const c of cars) {
      if (!c.active) continue
      const target = clamp(c.latTarget, -lim, lim)
      c.lat = this.fresh ? target : damp(c.lat, target, 0.45, Math.abs(dt))
      place(track, c.dist, c.lat, c.pit, c.box, this.pp)
      c.x = this.pp.x
      c.y = this.pp.y
      c.z = this.pp.z
      c.yaw = this.pp.yaw
      c.slope = this.pp.slope
      c.k = this.pp.k
      c.aLat = c.v * c.v * c.k
      c.steer = clamp(Math.atan(WHEELBASE * c.k) * 1.35, -0.5, 0.5)
      // Faster than this and the spokes appear to run backwards on a 60 Hz screen.
      if (dt > 0) c.spin = (c.spin + Math.min(c.v / 0.36, 22) * Math.min(real, 0.05)) % (Math.PI * 2)
    }
    this.fresh = false
  }
}
