// Which two laps to compare, using only what the viewer has already reached.
import type { Engine } from '../core/engine'
import type { PosSample } from '../core/types'

/** Two laps: the same lap of two cars, or two laps of one car (`rival` equals the driver, `vs` is the earlier lap). */
export interface Pick { rival: string; lap: number; vs: number }

/** Below this share of the lap there is not enough road to compare, so the lap before is the better start. */
const ENOUGH = 0.3

/** A lap may be offered once the car has started it. */
export const started = (engine: Engine, code: string, lap: number, t: number): boolean => {
  const row = engine.lapRow(code, lap)
  return row != null && row.tStart <= t && t > 0
}

/** Share of a lap a car has driven by t, 0..1. */
export function driven(engine: Engine, code: string, lap: number, t: number): number {
  const row = engine.lapRow(code, lap)
  if (!row || row.tStart > t) return 0
  if (row.tEnd != null && row.tEnd <= t) return 1
  const p = engine.pos(code, t, {} as PosSample)
  return p ? Math.max(0, Math.min(1, p.progress - (lap - 1))) : 0
}

/** Laps both cars have started, oldest first. */
export function lapsFor(engine: Engine, me: string, rival: string, t: number): number[] {
  const out: number[] = []
  for (let lap = 1; lap <= engine.race.totalLaps; lap++) if (started(engine, me, lap, t) && started(engine, rival, lap, t)) out.push(lap)
  return out
}

/** The newest lap worth opening: the current one, unless it has only just begun. */
export function newestLap(engine: Engine, me: string, rival: string, t: number): number | null {
  const laps = lapsFor(engine, me, rival, t)
  const last = laps[laps.length - 1]
  if (last == null) return null
  const share = Math.min(driven(engine, me, last, t), driven(engine, rival, last, t))
  return share < ENOUGH && laps.length > 1 ? laps[laps.length - 2] : last
}

/** The car ahead, or the car behind for the leader; then whoever is nearest and has a lap to compare. */
export function opening(engine: Engine, me: string, t: number): Pick | null {
  if (t <= 0) return null
  const order = engine.order(t)
  const i = order.findIndex((r) => r.code === me)
  if (i < 0) return null
  const near = [...order.slice(0, i).reverse(), ...order.slice(i + 1)]
  const ranked = i === 0 ? near : [near[0], ...near.slice(1).sort((a, b) => Math.abs(a.pos - order[i].pos) - Math.abs(b.pos - order[i].pos))]
  for (const r of ranked) {
    if (r.retired && !order[i].retired) continue
    const lap = newestLap(engine, me, r.code, t)
    if (lap != null) return { rival: r.code, lap, vs: lap }
  }
  return null
}

/** Reads the address bar. Anything unknown, or from a lap not reached yet, falls back to the opening choice. */
export function parsePick(engine: Engine, me: string, t: number, q: URLSearchParams): Pick | null {
  const code = q.get('duel')?.toUpperCase() ?? ''
  const num = (k: string) => (/^\d{1,2}$/.test(q.get(k) ?? '') ? Number(q.get(k)) : null)
  const lap = num('dlap')
  const vs = num('dvs')
  if (!engine.race.drivers.some((d) => d.code === code)) return opening(engine, me, t)
  if (code === me) {
    const mine = lap != null && started(engine, me, lap, t) ? lap : newestLap(engine, me, me, t)
    if (mine == null || mine < 2) return opening(engine, me, t)
    return { rival: me, lap: mine, vs: vs != null && vs < mine && started(engine, me, vs, t) ? vs : mine - 1 }
  }
  if (lap != null && started(engine, me, lap, t) && started(engine, code, lap, t)) return { rival: code, lap, vs: lap }
  const best = newestLap(engine, me, code, t)
  return best == null ? opening(engine, me, t) : { rival: code, lap: best, vs: best }
}

export function writePick(q: URLSearchParams, p: Pick | null, me: string): URLSearchParams {
  for (const k of ['duel', 'dlap', 'dvs']) q.delete(k)
  if (!p) return q
  q.set('duel', p.rival)
  q.set('dlap', String(p.lap))
  if (p.rival === me) q.set('dvs', String(p.vs))
  return q
}

/** The quickest full lap a car has completed before `lap`, stops and slow laps left out. */
export function bestBefore(engine: Engine, code: string, lap: number, t: number): number | null {
  let best: { lap: number; s: number } | null = null
  for (let n = 2; n < lap; n++) {
    const r = engine.lapRow(code, n)
    if (!r || r.timeS == null || r.tEnd == null || r.tEnd > t || r.pitIn || r.pitOut) continue
    if (!best || r.timeS < best.s) best = { lap: n, s: r.timeS }
  }
  return best?.lap ?? null
}
