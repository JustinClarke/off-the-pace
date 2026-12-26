// Which moments this viewer gets, and where to start so that each one is seen happening.
import type { Engine } from '../core/engine'
import type { Moment } from '../core/types'

/** A moment's t is the event itself, so playback starts this much earlier. */
export const LEAD_S = 8
/** Two moments closer than this are one stop: the second is already on its way. */
const APART_S = 4

export const leadIn = (m: Pick<Moment, 't'>, tStart: number) => Math.max(tStart, m.t - LEAD_S)

/** Where "next" goes. Always forward by at least a few seconds, or null when nothing is left. */
export function nextStop(moments: Moment[], t: number, tStart: number): number | null {
  const m = moments.find((x) => leadIn(x, tStart) >= t + APART_S)
  return m ? leadIn(m, tStart) : null
}

/** Where "previous" goes: the moment being watched, from its beginning; from there, the one before. */
export function previousStop(moments: Moment[], t: number, tStart: number): number | null {
  for (let i = moments.length - 1; i >= 0; i--) {
    const at = leadIn(moments[i], tStart)
    if (at <= t - APART_S) return at
  }
  return null
}

/** The moments shown to someone riding with `driver`, in time order. */
export function momentsFor(engine: Engine, moments: Moment[], driver: string): Moment[] {
  const noData = engine.race.drivers.some((d) => d.code === driver && !d.hasTelemetry)
  const home = Math.max(engine.finishT(driver) ?? -Infinity, engine.flagT ?? -Infinity)
  const place = new Map(engine.race.drivers.map((d) => [d.code, d.finish]))
  const moved = new Set(Number.isFinite(engine.officialT) ? engine.order(engine.officialT).filter((r) => r.pos !== place.get(r.code)).map((r) => r.code) : [])
  return moments
    .filter((m) => m.origin === 'curated' || m.importance >= 3 || (m.importance >= 2 && m.drivers.includes(driver)))
    .filter((m) => {
      if (m.kind !== 'retirement' || m.origin === 'curated') return true
      // Not "out" if it reached the flag (a disqualification comes later), and nothing said about a car we have no data for.
      return m.drivers.every((d) => engine.finishT(d) == null) && !(noData && m.drivers.includes(driver))
    })
    .map((m) => {
      // The start is named when it happens, not before.
      if (m.kind === 'start' && m.t < 0) return { ...m, t: 0 }
      if (m.kind !== 'finish' || m.origin !== 'data') return m
      // The result waits until your own car is home, and if it will not match the road, until it is official.
      const t = Math.max(m.t, home, m.drivers.some((d) => moved.has(d)) ? engine.officialT + 0.1 : 0)
      return t === m.t ? m : { ...m, t, tEnd: Math.max(t, m.tEnd) }
    })
    .sort((a, b) => a.t - b.t)
}
