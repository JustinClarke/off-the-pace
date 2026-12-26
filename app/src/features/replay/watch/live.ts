// Turns the clock into the few discrete facts React needs. Components re-render when these change, never per frame.
import { useEffect, useState, useSyncExternalStore } from 'react'
import type { Engine } from '../core/engine'
import type { Moment, OrderRow, PosSample, ReplayClock, TrackStatus } from '../core/types'

export type Phase = 'grid' | 'race' | 'flag'

export interface Snapshot {
  /** Running order, steadied: two cars side by side do not swap back and forth. */
  rows: OrderRow[]
  /** The race lap, as a broadcast shows it. */
  lap: number
  status: TrackStatus
  phase: Phase
  me: OrderRow | null
  ahead: OrderRow | null
  behind: OrderRow | null
  /** Moments already reached. */
  seen: number
  myLap: number
  playing: boolean
  speed: number
  /** My car has taken the flag. */
  finished: boolean
  /** The order shown is the official classification. */
  official: boolean
  rain: boolean
}

/** Metres one car must be clear of another before the shown order changes. */
const CLEAR_M = 6
/** Most often that the order is worked out, in wall milliseconds. */
const EVERY_MS = 100

export interface LiveStore {
  get(): Snapshot
  subscribe(fn: () => void): () => void
  /** The moments counted by `seen`. */
  readonly moments: Moment[]
  dispose(): void
}

/** Keep the shown order unless a car is clearly past another. */
export function steady(prev: string[], rows: OrderRow[], progressOf: (code: string) => number, lengthM: number): OrderRow[] {
  const by = new Map(rows.map((r) => [r.code, r]))
  const list = prev.map((c) => by.get(c)).filter((r): r is OrderRow => r != null)
  if (list.length !== rows.length) return rows
  for (let pass = 0; pass < list.length; pass++) {
    let moved = false
    for (let i = 1; i < list.length; i++) {
      const a = list[i - 1]
      const b = list[i]
      if (b.pos >= a.pos) continue
      const clear = (progressOf(b.code) - progressOf(a.code)) * lengthM
      if (a.retired || b.retired || !(Math.abs(clear) < CLEAR_M)) {
        list[i - 1] = b
        list[i] = a
        moved = true
      }
    }
    if (!moved) break
  }
  return list
}

export function createLive(engine: Engine, clock: ReplayClock, moments: Moment[], me: string): LiveStore {
  const subs = new Set<() => void>()
  const out = {} as PosSample
  const signature = (s: Snapshot) =>
    s.rows.map((r) => `${r.code}${r.inPit ? 'p' : ''}${r.retired ? 'x' : ''}${r.lapsDown}${r.compound}${r.tyreAge}`).join() +
    [s.lap, s.status, s.phase, s.seen, s.myLap, s.playing, s.speed, s.finished, s.official, s.rain, s.me?.code].join('|')

  const read = (t: number, prev: Snapshot | null): Snapshot => {
    const raw = engine.order(t)
    const phase: Phase = t < 0 ? 'grid' : engine.flagT != null && t >= engine.flagT ? 'flag' : 'race'
    const rows = prev && phase === 'race' && prev.phase === 'race'
      ? steady(prev.rows.map((r) => r.code), raw, (c) => engine.pos(c, t, out)?.progress ?? NaN, engine.race.track.lengthM)
      : raw
    const i = rows.findIndex((r) => r.code === me)
    const near = (r: OrderRow | undefined) => (r && !r.retired ? r : null)
    const mine = rows[i] ?? null
    let seen = 0
    while (seen < moments.length && moments[seen].t <= t) seen++
    let rain = false
    for (const w of engine.race.weather) if (w.t <= t) rain = w.rain
    const fin = engine.finishT(me)
    return {
      rows, phase, seen, rain,
      lap: engine.raceLapAt(t),
      status: engine.statusAt(t),
      me: mine,
      ahead: mine && !mine.retired ? near(rows[i - 1]) : null,
      behind: mine && !mine.retired ? near(rows[i + 1]) : null,
      myLap: engine.lapAt(me, t),
      playing: clock.playing(),
      speed: clock.speed(),
      finished: phase === 'flag' && fin != null && t >= fin,
      official: phase === 'flag' && t > engine.officialT,
    }
  }

  let snap = read(clock.now(), null)
  let sig = signature(snap)
  let lastWall = 0
  let lastT = clock.now()
  const update = (t: number, fresh: boolean) => {
    const next = read(t, fresh ? null : snap)
    const s = signature(next)
    if (s === sig) return
    sig = s
    snap = next
    subs.forEach((fn) => fn())
  }
  const offFrame = clock.onFrame((t) => {
    if (t === lastT) return
    const wall = performance.now()
    const jumped = t < lastT || t - lastT > 1 + 0.4 * clock.speed()
    if (!jumped && wall - lastWall < EVERY_MS) return
    lastWall = wall
    lastT = t
    update(t, jumped)
  })
  const offChange = clock.onChange(() => update(clock.now(), false))

  return {
    moments,
    get: () => snap,
    subscribe(fn) {
      subs.add(fn)
      return () => void subs.delete(fn)
    },
    dispose() {
      offFrame()
      offChange()
      subs.clear()
    },
  }
}

export const useLive = (live: LiveStore) => useSyncExternalStore(live.subscribe, live.get)

export function useMedia(query: string): boolean {
  const [on, setOn] = useState(() => window.matchMedia(query).matches)
  useEffect(() => {
    const m = window.matchMedia(query)
    const fn = () => setOn(m.matches)
    m.addEventListener('change', fn)
    return () => m.removeEventListener('change', fn)
  }, [query])
  return on
}

/** Eases a shown number towards the measured one, and snaps when the change is too big to be the same story. */
export function createSmoother(snap = 1.5, k = 0.35) {
  let v: number | null = null
  return (x: number | null): number | null => {
    if (x == null) return (v = null)
    v = v == null || Math.abs(x - v) > snap ? x : v + (x - v) * k
    return v
  }
}

/** How the gap between two cars changed since the same point one lap earlier. null when a stop, a safety car or lap 1 makes it meaningless. */
export function gapTrend(engine: Engine, behind: string, ahead: string, t: number): number | null {
  const p = engine.pos(behind, t)?.progress
  if (p == null || p < 1) return null
  const now = engine.timeAt(ahead, p)
  const mineThen = engine.timeAt(behind, p - 1)
  const aheadThen = engine.timeAt(ahead, p - 1)
  if (now == null || mineThen == null || aheadThen == null) return null
  const from = Math.min(mineThen, aheadThen)
  if (engine.race.pits.some((x) => (x.d === behind || x.d === ahead) && x.tIn <= t && (x.tOut ?? Infinity) >= from)) return null
  if (engine.race.status.some((s) => s.status !== 'green' && s.status !== 'yellow' && s.t0 <= t && s.t1 >= from)) return null
  return t - now - (mineThen - aheadThen)
}

/** When a moment's full text may be read. A pit stop's text gives its length and where the car comes out, so it waits for the exit. */
export function revealT(engine: Engine, m: Moment): number {
  if (m.kind !== 'pit') return m.t
  const stop = engine.race.pits.find((p) => m.drivers.includes(p.d) && Math.abs(p.tIn - m.t) < 30)
  return Math.max(m.t, stop?.tOut ?? m.tEnd)
}

/** True once the clock is past t. Re-renders only when that flips. */
export function usePast(clock: ReplayClock, t: number): boolean {
  return useSyncExternalStore(clock.onFrame, () => clock.now() >= t)
}
