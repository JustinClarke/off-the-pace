// One race in memory: samples cars, runs the order and measures gaps at any second. No React, no DOM.
import { loadCarFile } from './loader'
import type {
  CarSample, LapRow, OrderRow, PosSample, RaceData, ReplayEngine, TrackPoint, TrackStatus,
} from './types'

/** Beyond the contract: what the watch page needs for its HUD and timeline. */
export interface Engine extends ReplayEngine {
  /** When a car first got past this progress (laps + fraction). null = never, or it was already past when data begins. */
  timeAt(code: string, progress: number): number | null
  /** Seconds `behind` runs after `ahead` at t, measured at the same point of the race. */
  gap(behind: string, ahead: string, t: number): number | null
  /** When a car took the flag; null if it did not. */
  finishT(code: string): number | null
  /** The winner taking the flag. */
  readonly flagT: number | null
  /** The lap a car is on: 1 on the grid, never above the race distance. */
  lapAt(code: string, t: number): number
  /** The leader's lap, as a broadcast shows it. */
  raceLapAt(t: number): number
  /** When the leader started each lap; index 0 = lap 1. */
  readonly lapStarts: number[]
  lapRow(code: string, lap: number): LapRow | null
  carLoaded(code: string): boolean
  /** From here the order is the official classification, penalties included. */
  readonly officialT: number
  readonly hz: number
}

interface Track { n: number; step: number; len: number; c: Float64Array }
interface Car {
  k: number
  first: number
  last: number
  finishT: number | null
  finishLaps: number
  retiredT: number | null
  grid: number
  laps: LapRow[]
}
interface CarData { speed: Uint16Array; rpm: Uint16Array; throttle: Uint8Array; brake: Uint8Array; gear: Uint8Array; drs: Uint8Array }

const MISSING_XY = -32768
/** Metres off the line where the drawn car starts, then finishes, leaving the centreline for its measured position. */
const OFF_NEAR = 10
const OFF_FAR = 20
/** Metres along the road where a measured position no longer fits the car's progress. */
const ALONG_MAX = 40

const SEVERITY: Record<TrackStatus, number> = { green: 0, yellow: 1, vsc: 2, sc: 3, red: 4 }

const makeTrack = (race: RaceData): Track => {
  const c = Float64Array.from(race.track.centerline)
  const n = c.length / 3
  return { n, step: race.track.lengthM / n, len: race.track.lengthM, c }
}

/** Catmull-Rom through the centreline: smooth position and heading at any distance. */
function sampleTrack(tr: Track, s: number, out: TrackPoint): TrackPoint {
  const { n, c, step, len } = tr
  const u = ((((s % len) + len) % len) / step) % n
  const i = Math.floor(u)
  const f = u - i
  const a = ((i + n - 1) % n) * 3
  const b = i * 3
  const d = ((i + 1) % n) * 3
  const e = ((i + 2) % n) * 3
  const f2 = f * f
  const f3 = f2 * f
  const w0 = -0.5 * f3 + f2 - 0.5 * f
  const w1 = 1.5 * f3 - 2.5 * f2 + 1
  const w2 = -1.5 * f3 + 2 * f2 + 0.5 * f
  const w3 = 0.5 * f3 - 0.5 * f2
  const g0 = -1.5 * f2 + 2 * f - 0.5
  const g1 = 4.5 * f2 - 5 * f
  const g2 = -4.5 * f2 + 4 * f + 0.5
  const g3 = 1.5 * f2 - f
  out.x = w0 * c[a] + w1 * c[b] + w2 * c[d] + w3 * c[e]
  out.y = w0 * c[a + 1] + w1 * c[b + 1] + w2 * c[d + 1] + w3 * c[e + 1]
  out.z = w0 * c[a + 2] + w1 * c[b + 2] + w2 * c[d + 2] + w3 * c[e + 2]
  const tx = g0 * c[a] + g1 * c[b] + g2 * c[d] + g3 * c[e]
  const ty = g0 * c[a + 1] + g1 * c[b + 1] + g2 * c[d + 1] + g3 * c[e + 1]
  const tz = g0 * c[a + 2] + g1 * c[b + 2] + g2 * c[d + 2] + g3 * c[e + 2]
  const m = Math.hypot(tx, ty, tz) || 1
  out.tx = tx / m
  out.ty = ty / m
  out.tz = tz / m
  return out
}

const point = (): TrackPoint => ({ x: 0, y: 0, z: 0, tx: 1, ty: 0, tz: 0 })
const smooth01 = (a: number, b: number, v: number) => {
  const k = Math.min(1, Math.max(0, (v - a) / (b - a)))
  return k * k * (3 - 2 * k)
}

export function createEngine(race: RaceData, positions: ArrayBuffer): Engine {
  const { hz, n, drivers: codes } = race.positions
  const N = codes.length * n
  // A copy: interior holes are filled below.
  const prog = new Float32Array(positions.slice(0, N * 4))
  const rawX = new Int16Array(positions, N * 4, N)
  const rawY = new Int16Array(positions, N * 6, N)
  const flags = new Uint8Array(positions, N * 8, N)
  const offX = new Float32Array(N)
  const offY = new Float32Array(N)
  const track = makeTrack(race)
  const t0 = race.tStart
  const total = race.totalLaps

  const lapsBy = new Map<string, LapRow[]>()
  for (const l of race.laps) {
    const list = lapsBy.get(l.d)
    list ? list.push(l) : lapsBy.set(l.d, [l])
  }
  for (const list of lapsBy.values()) list.sort((a, b) => a.lap - b.lap)

  /** The first car to complete the distance ends the race for everyone. */
  const endT = race.laps.reduce((m, l) => (l.lap >= total && l.tEnd != null ? Math.min(m, l.tEnd) : m), Infinity)

  const cars = new Map<string, Car>()
  const infoBy = new Map(race.drivers.map((d) => [d.code, d]))
  const tp = point()
  codes.forEach((code, di) => {
    const k = di * n
    let first = 0
    while (first < n && Number.isNaN(prog[k + first])) first++
    let last = n - 1
    while (last >= first && Number.isNaN(prog[k + last])) last--
    for (let i = first + 1; i <= last; i++) {
      // Non-decreasing by contract; binary search relies on it, so enforce it.
      if (!(prog[k + i] >= prog[k + i - 1])) prog[k + i] = prog[k + i - 1]
    }
    const info = infoBy.get(code)
    const laps = lapsBy.get(code) ?? []
    const lastLap = laps[laps.length - 1]
    // A disqualified car is listed as stopped when its data ends, but it raced to the flag like the others.
    const finishT = lastLap?.tEnd != null && (info?.retiredT == null || lastLap.tEnd >= endT) ? lastLap.tEnd : null
    const retiredT = finishT == null ? (info?.retiredT ?? null) : null
    cars.set(code, {
      k, first, last, laps, retiredT, finishT,
      finishLaps: lastLap?.lap ?? 0,
      grid: info?.grid ? info.grid : info?.grid === 0 ? 900 + di : 950 + di,
    })

    // How far the measured position sits from the centreline, kept only where it matters (pit lane, run-off).
    const w = new Float32Array(n)
    for (let i = first; i <= last; i++) {
      const j = k + i
      if (rawX[j] === MISSING_XY || rawY[j] === MISSING_XY) continue
      sampleTrack(track, prog[j] * track.len, tp)
      offX[j] = rawX[j] / 10 - tp.x
      offY[j] = rawY[j] / 10 - tp.y
      // Far ahead of or behind its own progress: the source froze or jumped. Trust the road instead.
      if (Math.abs(offX[j] * tp.tx + offY[j] * tp.ty) > ALONG_MAX) {
        offX[j] = offY[j] = 0
        continue
      }
      w[i] = flags[j] & 1 ? 1 : smooth01(OFF_NEAR, OFF_FAR, Math.hypot(offX[j], offY[j]))
    }
    // Ease on and off the line over about a second, so entering the pit lane is a move and not a jump.
    const r = Math.max(1, Math.round(hz * 0.6))
    let sum = 0
    for (let i = first; i < Math.min(first + r, last + 1); i++) sum += w[i]
    for (let i = first; i <= last; i++) {
      if (i + r <= last) sum += w[i + r]
      if (i - r - 1 >= first) sum -= w[i - r - 1]
      const m = sum / (Math.min(last, i + r) - Math.max(first, i - r) + 1)
      offX[k + i] *= m
      offY[k + i] *= m
    }
  })

  const all = codes.map((c) => cars.get(c)!)
  const reds = race.status.filter((x) => x.status === 'red')
  /** Once the last car is home the official classification takes over: it includes time penalties. */
  const lastHomeT = race.drivers.every((d) => d.finish != null) ? all.reduce((m, c) => Math.max(m, c.finishT ?? 0), 0) : Infinity
  const flagT = all.reduce<number | null>(
    (m, c) => (c.finishT != null && c.finishLaps >= total && (m == null || c.finishT < m) ? c.finishT : m), null)

  /** Monotone cubic: speed changes smoothly between samples and the car never rolls backwards. */
  const progressAt = (car: Car, t: number): number => {
    const u = (t - t0) * hz
    if (u < car.first || u > car.last + 1 || car.last < car.first) return NaN
    const i = Math.min(car.last, Math.floor(u))
    const { k } = car
    const p1 = prog[k + i]
    if (i >= car.last) return p1
    const p2 = prog[k + i + 1]
    const d = p2 - p1
    if (d <= 0) return p1
    const dPrev = i > car.first ? p1 - prog[k + i - 1] : d
    const dNext = i + 2 <= car.last ? prog[k + i + 2] - p2 : d
    const m1 = dPrev <= 0 ? 0 : (2 * dPrev * d) / (dPrev + d)
    const m2 = dNext <= 0 ? 0 : (2 * dNext * d) / (dNext + d)
    const f = u - i
    const f2 = f * f
    const f3 = f2 * f
    return p1 + (f3 - 2 * f2 + f) * m1 + (3 * f2 - 2 * f3) * d + (f3 - f2) * m2
  }

  /** Progress for ranking: holds the last known value after the data stops. */
  const heldProgress = (car: Car, t: number): number => {
    if (car.last < car.first) return -Infinity
    const u = (t - t0) * hz
    if (u <= car.first) return prog[car.k + car.first]
    if (u >= car.last) return prog[car.k + car.last]
    return progressAt(car, t)
  }

  const timeAtCar = (car: Car, p: number): number | null => {
    const { k, first, last } = car
    if (last < first || !(p >= prog[k + first]) || p > prog[k + last]) return null
    let lo = first
    let hi = last
    // Last sample at or before p: a car that stood still "passes" the point when it moves off.
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1
      if (prog[k + mid] <= p) lo = mid
      else hi = mid - 1
    }
    if (lo === last) return t0 + last / hz
    const a = prog[k + lo]
    const b = prog[k + lo + 1]
    return t0 + (lo + (b > a ? (p - a) / (b - a) : 0)) / hz
  }

  const finished = (c: Car, t: number) => c.finishT != null && t >= c.finishT && flagT != null && t >= flagT
  const retired = (c: Car, t: number) => c.retiredT != null && t >= c.retiredT

  const gapCars = (me: Car, ahead: Car, t: number): number | null => {
    if (t < 0) return null
    if (finished(me, t) && finished(ahead, t) && me.finishLaps === ahead.finishLaps) {
      const d = me.finishT! - ahead.finishT!
      // Home first but classified behind: the gap on the road says nothing about the result.
      return d < 0 ? null : d
    }
    const at = finished(me, t) ? me.finishT! : t
    const p = finished(me, t) ? me.finishLaps : progressAt(me, t)
    if (Number.isNaN(p)) return null
    const when = timeAtCar(ahead, p)
    // Before the car ahead's own grid slot there is nothing to measure.
    if (when == null || when < 0) return null
    // A stoppage between the two passes would be counted as gap, so there is none until both have passed since.
    for (const r of reds) if (r.t0 < at && r.t1 > when) return null
    return Math.max(0, at - when)
  }

  const lapOfProgress = (p: number) => Math.min(total, Math.max(1, Math.floor(p + 1e-6) + 1))
  const lapAt = (code: string, t: number) => {
    const c = cars.get(code)
    if (!c || t <= 0) return 1
    const p = heldProgress(c, t)
    return Number.isFinite(p) ? lapOfProgress(finished(c, t) ? c.finishLaps - 0.5 : p) : 1
  }
  const lapRow = (code: string, lap: number) => {
    const list = lapsBy.get(code)
    if (!list) return null
    const guess = list[lap - 1]
    return guess?.lap === lap ? guess : (list.find((l) => l.lap === lap) ?? null)
  }

  const stopAt = (code: string, t: number) => race.pits.find((p) => p.d === code && t >= p.tIn && t < (p.tOut ?? Infinity)) ?? null

  // Lap starts for the timeline: the first car to begin each lap.
  const lapStarts: number[] = [0]
  for (let lap = 2; lap <= total; lap++) {
    let best = Infinity
    for (const l of race.laps) if (l.lap === lap - 1 && l.tEnd != null && l.tEnd < best) best = l.tEnd
    lapStarts.push(Number.isFinite(best) ? Math.max(best, lapStarts[lap - 2]) : lapStarts[lap - 2])
  }

  const compute = (t: number): OrderRow[] => {
    const rows = codes.map((code) => {
      const c = cars.get(code)!
      const fin = finished(c, t)
      const out = retired(c, t)
      const p = fin ? c.finishLaps : out ? heldProgress(c, c.retiredT!) : heldProgress(c, t)
      return { code, c, fin, out, p }
    })
    const official = flagT != null && t > lastHomeT
    rows.sort((a, b) => {
      if (official) return infoBy.get(a.code)!.finish! - infoBy.get(b.code)!.finish!
      if (a.out !== b.out) return a.out ? 1 : -1
      if (t <= 0) return a.c.grid - b.c.grid
      if (a.fin && b.fin) return b.p - a.p || a.c.finishT! - b.c.finishT!
      // The leader stops the count: a car that has not reached the flag cannot pass one that has.
      if (a.fin !== b.fin) return b.p === a.p ? (a.fin ? -1 : 1) : b.p - a.p
      return b.p - a.p || a.c.grid - b.c.grid
    })
    const lead = rows[0]
    const list = rows.map((r, i) => {
      const ahead = rows[i - 1]
      // In the pit lane the old tyres stay on show until the car is out again.
      const stop = stopAt(r.code, t)
      const lap = lapRow(r.code, stop ? stop.lap : lapAt(r.code, t))
      const u = Math.round((t - t0) * hz)
      const inData = u >= r.c.first && u <= r.c.last
      const down = r.out || t <= 0 ? 0 : r.fin && lead.fin ? lead.p - r.p : Math.floor(lead.p - r.p + 1e-6)
      return {
        code: r.code,
        pos: i + 1,
        gapLeader: r.out || t <= 0 ? null : i === 0 ? 0 : gapCars(r.c, lead.c, t),
        gapAhead: r.out || t <= 0 || !ahead ? null : gapCars(r.c, ahead.c, t),
        lapsDown: Math.max(0, down),
        inPit: !r.out && inData && (flags[r.c.k + u] & 1) === 1,
        retired: r.out,
        compound: lap?.compound ?? null,
        tyreAge: lap?.tyreAge ?? null,
      }
    })
    // Classified behind a car with a larger gap: a penalty moved it, and the size of that is not in the data.
    if (official) {
      let most = 0
      for (const r of list) {
        if (r.gapLeader == null || r.lapsDown > 0) continue
        if (r.gapLeader < most) r.gapLeader = r.gapAhead = null
        else most = r.gapLeader
      }
    }
    return list
  }
  let memoT = NaN
  let memo: OrderRow[] = []

  const carData = new Map<string, CarData>()
  const loading = new Map<string, Promise<void>>()
  const num = (a: Uint8Array | Uint16Array, i: number, f: number, miss: number, scale: number): number | null => {
    const v = a[i]
    if (v === miss) return null
    const w = i + 1 < n ? a[i + 1] : miss
    return (w === miss ? v : v + (w - v) * f) * scale
  }

  const engine: Engine = {
    race,
    hz,
    flagT,
    officialT: lastHomeT,
    lapStarts,
    pos(code, t, out) {
      const c = cars.get(code)
      if (!c || retired(c, t)) return null
      const p = progressAt(c, t)
      if (Number.isNaN(p)) return null
      const o = out ?? ({} as PosSample)
      const u = (t - t0) * hz
      const i = Math.min(c.last, Math.floor(u))
      const j = Math.min(c.last, i + 1)
      const f = u - i
      const a = c.k + i
      const b = c.k + j
      sampleTrack(track, p * track.len, tp)
      o.x = tp.x + offX[a] + (offX[b] - offX[a]) * f
      o.y = tp.y + offY[a] + (offY[b] - offY[a]) * f
      o.progress = p
      o.lap = lapOfProgress(p)
      o.s = (((p % 1) + 1) % 1) * track.len
      const fl = flags[a]
      o.inPit = (fl & 1) !== 0
      o.stopped = (fl & 2) !== 0
      o.interpolated = (fl & 4) !== 0
      return o
    },
    car(code, t, out) {
      const d = carData.get(code)
      if (!d) return null
      const u = (t - t0) * hz
      if (u < 0 || u > n - 1) return null
      const i = Math.floor(u)
      const f = u - i
      const o = out ?? ({} as CarSample)
      o.t = t
      o.speed = num(d.speed, i, f, 65535, 0.1)
      o.rpm = num(d.rpm, i, f, 65535, 1)
      o.throttle = num(d.throttle, i, f, 255, 1)
      o.brake = d.brake[i] === 255 ? null : d.brake[i] === 1
      o.gear = d.gear[i] === 255 ? null : d.gear[i]
      o.drs = d.drs[i] === 255 ? null : (d.drs[i] as 0 | 1 | 2)
      return o.speed == null && o.rpm == null && o.throttle == null && o.gear == null ? null : o
    },
    loadCar(code) {
      const known = loading.get(code)
      if (known) return known
      const p = loadCarFile(race.raceId, code, n).then((buf) => {
        carData.set(code, {
          speed: new Uint16Array(buf, 0, n),
          rpm: new Uint16Array(buf, 2 * n, n),
          throttle: new Uint8Array(buf, 4 * n, n),
          brake: new Uint8Array(buf, 5 * n, n),
          gear: new Uint8Array(buf, 6 * n, n),
          drs: new Uint8Array(buf, 7 * n, n),
        })
      })
      loading.set(code, p)
      // A failed load may be tried again.
      p.catch(() => loading.delete(code))
      return p
    },
    carLoaded: (code) => carData.has(code),
    trackAt: (s, out) => sampleTrack(track, s, out ?? point()),
    order(t) {
      if (t !== memoT) {
        memo = compute(t)
        memoT = t
      }
      return memo
    },
    statusAt(t) {
      let best: TrackStatus = 'green'
      for (const s of race.status) if (t >= s.t0 && t < s.t1 && SEVERITY[s.status] > SEVERITY[best]) best = s.status
      return best
    },
    timeAt(code, p) {
      const c = cars.get(code)
      return c ? timeAtCar(c, p) : null
    },
    gap(behind, ahead, t) {
      const a = cars.get(behind)
      const b = cars.get(ahead)
      return a && b ? gapCars(a, b, t) : null
    },
    finishT: (code) => cars.get(code)?.finishT ?? null,
    lapAt,
    raceLapAt(t) {
      let lo = 0
      let hi = lapStarts.length - 1
      while (lo < hi) {
        const mid = (lo + hi + 1) >> 1
        if (lapStarts[mid] <= t) lo = mid
        else hi = mid - 1
      }
      return lo + 1
    },
    lapRow,
  }
  return engine
}
