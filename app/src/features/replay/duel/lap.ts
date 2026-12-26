// One car's lap as a function of distance: when it reached each point of the track, and what the driver was doing there.
import type { Engine } from '../core/engine'
import type { CarSample, LapRow, PosSample } from '../core/types'

/** Metres between points. A car covers 6 to 20 m between two samples, so nothing finer exists. */
export const STEP_M = 5
/** Seconds between looks at the progress curve when turning it round. */
const LOOK_S = 0.05

export interface LapTrace {
  code: string
  lap: number
  row: LapRow
  /** Official lap time; null while the lap is still running or when the source has none. */
  timeS: number | null
  /** Points at 0, STEP_M, ... and the line itself. Shared by every trace of the same circuit. */
  s: Float64Array
  /** Seconds since this lap began, at each point. NaN beyond `reachedM`. */
  time: Float64Array
  /** The clock time that belongs to each point, before any correction: use it to look the car up in the engine. */
  raw: Float64Array
  speed: Float64Array
  throttle: Float64Array
  /** 1, 0, or NaN for no data. */
  brake: Float64Array
  drs: Float64Array
  /** 1 where the car was in the pit lane. */
  pit: Uint8Array
  /** How far round the lap the data may be shown, in metres. */
  reachedM: number
  complete: boolean
  hasCar: boolean
  /** Seconds the replay's own lap length differed from the official one before it was corrected. null when not complete. */
  lapFixS: number | null
  /** The replay's own time at the end of sectors 1 and 2 minus the official one. null where either is missing. */
  sectorFixS: [number | null, number | null]
  /** Part of the lap whose position was guessed over a hole in the source. */
  guessed: number
}

export function gridOf(lengthM: number): Float64Array {
  const n = Math.floor((lengthM - 1e-6) / STEP_M) + 1
  const s = new Float64Array(n + 1)
  for (let i = 0; i < n; i++) s[i] = i * STEP_M
  s[n] = lengthM
  return s
}

/** Straight-line reading of a trace at any distance. */
export function readAt(t: { s: Float64Array }, v: Float64Array, s: number): number {
  const last = t.s.length - 1
  const i = Math.max(0, Math.min(last - 1, Math.floor(s / STEP_M)))
  const f = Math.max(0, Math.min(1, (s - t.s[i]) / (t.s[i + 1] - t.s[i])))
  if (f === 0) return v[i]
  if (f === 1) return v[i + 1]
  return v[i] + (v[i + 1] - v[i]) * f
}

/**
 * @param until the race time the viewer has reached. Nothing after it is read.
 */
export function traceLap(engine: Engine, code: string, lap: number, until: number): LapTrace | null {
  const row = engine.lapRow(code, lap)
  if (!row || row.tStart > until) return null
  const L = engine.race.track.lengthM
  const s = gridOf(L)
  const n = s.length
  const nan = () => new Float64Array(n).fill(NaN)
  const raw = nan(), time = nan(), speed = nan(), throttle = nan(), brake = nan(), drs = nan()
  const pit = new Uint8Array(n)
  const complete = row.tEnd != null && row.tEnd <= until
  const tEnd = complete ? row.tEnd! : Math.min(until, row.tEnd ?? Infinity)

  // Turn progress(time) round into time(distance). The first lap begins at the grid slot, behind the line.
  const out = {} as PosSample
  let i = 0
  let was = -Infinity
  let wasT = 0
  let guessed = 0
  let looks = 0
  const from = lap === 1 ? 0 : row.tStart - 1
  for (let t = from; i < n; t += LOOK_S) {
    // A complete lap may look a moment past its end: the last point sits on the line itself.
    if (t > (complete ? tEnd + 1 : tEnd) + 1e-9) break
    const p = engine.pos(code, t, out)
    if (!p) continue
    const d = (p.progress - (lap - 1)) * L
    looks++
    if (p.interpolated) guessed++
    while (i < n && s[i] <= d) {
      raw[i] = was === -Infinity || d <= was ? t : wasT + ((s[i] - was) / (d - was)) * (t - wasT)
      i++
    }
    was = d
    wasT = t
  }
  if (i < 2) return null
  const full = complete && i === n
  const timeS = complete ? (row.timeS ?? null) : null
  const official = timeS ?? (complete ? row.tEnd! - row.tStart : null)

  // The line stamps are exact and the curve is not quite: spread the few milliseconds between them evenly over the lap.
  const first = raw[0] - row.tStart
  const lapFixS = full && official != null ? raw[n - 1] - raw[0] - official : null
  for (let k = 0; k < i; k++) time[k] = raw[k] - row.tStart - first - (lapFixS ?? 0) * (s[k] / L)

  const c = {} as CarSample
  let hasCar = false
  for (let k = 0; k < i; k++) {
    if (engine.pos(code, raw[k], out)?.inPit) pit[k] = 1
    const q = engine.car(code, raw[k], c)
    if (!q) continue
    hasCar = true
    speed[k] = q.speed ?? NaN
    throttle[k] = q.throttle ?? NaN
    brake[k] = q.brake == null ? NaN : q.brake ? 1 : 0
    drs[k] = q.drs ?? NaN
  }

  const ends = engine.race.track.sectorS
  const beam = (at: number, want: number | null): number | null => {
    if (want == null || at > s[i - 1]) return null
    return readAt({ s }, time, at) - want
  }
  const both = row.s1 != null && row.s2 != null ? row.s1 + row.s2 : null
  // A sector time belongs to the viewer only once the car has been through it: beam() checks the distance reached.
  const sectorFixS: LapTrace['sectorFixS'] = ends ? [beam(ends[0], row.s1), beam(ends[1], both)] : [null, null]
  return {
    code, lap, row, timeS, s, time, raw, speed, throttle, brake, drs, pit, hasCar, lapFixS, sectorFixS,
    reachedM: s[i - 1], complete: full, guessed: looks ? guessed / looks : 0,
  }
}
