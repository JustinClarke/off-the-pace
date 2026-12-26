// The player's own laps on one track with one set of aids: the best, the last, and what they add up to. A lap that did not
// count changes nothing here, except sectors finished before it was spoiled: those were driven fair and square.
import type { LapResult } from './lap'
import { LOG_LAPS, loadBest, loadLast, loadLog, saveBest, saveLast, saveLog, type LapLog, type SavedLap } from './store'
import type { Assists, Verdict } from './types'
import type { Trace } from './trace'

/** What a finished lap means. Gaps in seconds, + = slower; NaN when there was nothing to compare with. */
export interface Outcome {
  /** null when the lap did not count. */
  verdict: Verdict | null
  /** The first counted lap: there is now a lap to beat. */
  first: boolean
  /** To the lap being chased. */
  gapS: number
  /** To the player's best before this lap. */
  bestGapS: number
  /** To the counted lap before this one. */
  prevGapS: number
  /** Seconds taken off the player's best time in each sector on this lap, 0 for none. */
  sectorGains: [number, number, number]
}

export class LapBook {
  best: SavedLap | null
  last: SavedLap | null
  readonly log: LapLog
  private gains: [number, number, number] = [0, 0, 0]
  private newBest = false
  private newLast = false
  private newLog = false

  constructor(readonly raceId: string, readonly aids: Assists, length: number) {
    this.best = loadBest(raceId, aids, length)
    this.last = loadLast(raceId, aids, length)
    const old = this.best
    let log = loadLog(raceId, aids, length)
    if (!log) log = { length, n: 0, firstS: 0, fromStart: true, bestS: Infinity, sectors: [null, null, null], times: [] }
    if (old) {
      // Laps saved before there was a log: the best of them is where the story starts.
      if (!log.n) { log.n = 1; log.firstS = old.trace.timeS; log.fromStart = false; log.times = [old.trace.timeS] }
      log.bestS = Math.min(log.bestS, old.trace.timeS)
      old.sectors?.forEach((t, i) => { log.sectors[i] = Math.min(t, log.sectors[i] ?? Infinity) })
    }
    // Without its own record the best lap is the last one there is.
    this.last ??= old
    this.log = log
  }

  /** Best time, or null before any lap has counted. */
  get bestS(): number | null { return this.log.n ? this.log.bestS : null }
  /** The three best sectors added up; null until all are known. */
  get ideal(): number | null {
    const [a, b, c] = this.log.sectors
    return a != null && b != null && c != null ? Math.min(a + b + c, this.log.n ? this.log.bestS : Infinity) : null
  }
  /** Seconds found since the first lap. */
  get gained(): number { return this.log.n > 1 ? Math.max(0, this.log.firstS - this.log.bestS) : 0 }

  lapStart() { this.gains = [0, 0, 0] }

  /** A sector driven while the lap still counted. True when it beats one driven before: the very first is no record. */
  sector(i: number, t: number): boolean {
    const old = this.log.sectors[i]
    if (old != null && t >= old) return false
    this.log.sectors[i] = t
    this.newLog = true
    if (old == null) return false
    this.gains[i] = old - t
    return true
  }

  finish(r: LapResult, chased: Trace | null): Outcome {
    const { log } = this
    const before = this.bestS
    const prev = log.times.length ? log.times[log.times.length - 1] : null
    const gapS = chased ? r.timeS - chased.timeS : NaN
    const o: Outcome = { verdict: null, first: false, gapS, bestGapS: before == null ? NaN : r.timeS - before, prevGapS: prev == null ? NaN : r.timeS - prev, sectorGains: this.gains }
    if (!r.valid || !r.trace) return o
    const record = before == null || r.timeS < before
    o.first = before == null
    o.verdict = record ? 'best' : (chased ? gapS : o.prevGapS) < 0 ? 'faster' : 'slower'
    this.last = { trace: r.trace, sectors: r.sectors }
    this.newLast = this.newLog = true
    // No recording of the best lap (storage was full when it was driven): this one is still something to chase.
    if (!this.best || r.timeS < this.best.trace.timeS) { this.best = this.last; this.newBest = true }
    if (!log.n) log.firstS = r.timeS
    log.n++
    log.bestS = before == null ? r.timeS : Math.min(before, r.timeS)
    log.times.push(r.timeS)
    if (log.times.length > LOG_LAPS) log.times.shift()
    return o
  }

  /** Writes what has changed. Slow enough to keep out of a frame. */
  save() {
    const { raceId, aids } = this
    if (this.newBest && this.best) saveBest(raceId, aids, this.best.trace, this.best.sectors)
    if (this.newLast && this.last) saveLast(raceId, aids, this.last.trace, this.last.sectors)
    if (this.newLog) saveLog(raceId, aids, this.log)
    this.newBest = this.newLast = this.newLog = false
  }
}
