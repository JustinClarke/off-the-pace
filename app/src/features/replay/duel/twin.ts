// Puts both laps on one clock that starts at zero, so any view that takes an engine can draw the two cars together.
import type { Engine } from '../core/engine'
import type { Comparison } from './compare'
import { readAt, type LapTrace } from './lap'

export interface Side { key: string; code: string }

/** Index-with-fraction where a rising table first reaches v, within the first `n` points. */
function seek(table: Float64Array, n: number, v: number): number {
  let lo = 0
  let hi = n - 1
  if (!(v > table[0])) return 0
  if (v >= table[hi]) return hi
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1
    if (table[mid] <= v) lo = mid
    else hi = mid
  }
  return lo + (v - table[lo]) / Math.max(1e-9, table[hi] - table[lo])
}

export interface Twin {
  engine: Engine
  keys: [string, string]
  /** Metres into the lap for each car after `t` seconds. */
  at(side: 0 | 1, t: number): number
  /** Seconds into the lap at which a car is at s metres. */
  timeOf(side: 0 | 1, s: number): number
  /** Race time a car is showing after `t` seconds. */
  raceTime(side: 0 | 1, t: number): number
  /** Seconds the first car is ahead at the point of the track it has reached. NaN = not known. */
  gapAt(t: number): number
  /** Both cars have done all there is to show. */
  endT: number
  /** Start both level at this distance, to look at one corner alone. null = level at the line. */
  levelAt(s: number | null): void
  levelM(): number | null
}

export function createTwin(engine: Engine, c: Comparison, keys: [string, string]): Twin {
  const lap: [LapTrace, LapTrace] = [c.a, c.b]
  const count = (t: LapTrace) => { let n = 0; while (n < t.s.length && t.s[n] <= t.reachedM && !Number.isNaN(t.time[n])) n++; return n }
  const n = [count(c.a), count(c.b)]
  // The second car runs on the corrected gap, so what is seen on the road agrees with every number beside it.
  const times = [c.a.time, c.b.time.map((v, i) => { const g = c.gap[i]; return Number.isNaN(g) ? v : c.a.time[i] + g })]
  let level = 0
  let levelS: number | null = null
  const local = (k: 0 | 1, t: number) => (k ? t + level : t)
  const index = (k: 0 | 1, t: number) => seek(times[k], n[k], local(k, t))
  const read = (v: Float64Array, i: number) => { const j = Math.floor(i); return j + 1 < v.length && i > j ? v[j] + (v[j + 1] - v[j]) * (i - j) : v[j] }
  const side = (key: string): 0 | 1 | null => (key === keys[0] ? 0 : key === keys[1] ? 1 : null)
  const twin: Engine = {
    ...engine,
    pos(key, t, out) {
      const k = side(key)
      return k == null ? null : engine.pos(lap[k].code, read(lap[k].raw, index(k, t)), out)
    },
    car(key, t, out) {
      const k = side(key)
      return k == null ? null : engine.car(lap[k].code, read(lap[k].raw, index(k, t)), out)
    },
    // Flags are told in words here; the road's colour already means something else.
    statusAt: () => 'green',
  }
  const at = (k: 0 | 1, t: number) => read(lap[k].s, index(k, t))
  return {
    engine: twin,
    keys,
    at,
    raceTime: (k, t) => read(lap[k].raw, index(k, t)),
    gapAt: (t) => readAt(c.a, c.gap, at(0, t)) - level,
    timeOf: (k, s) => readAt(lap[k], times[k], Math.min(s, lap[k].s[n[k] - 1])) - (k ? level : 0),
    endT: Math.max(times[0][n[0] - 1], times[1][n[1] - 1]),
    levelM: () => levelS,
    levelAt(s) { levelS = s; level = s == null ? 0 : readAt(c.a, c.gap, Math.min(s, c.reachedM)) },
  }
}
