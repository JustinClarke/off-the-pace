// Says when two laps should not be read as a straight fight. Every line states a fact from the data.
import type { Engine } from '../core/engine'
import { tyreInfo } from '../core/format'
import type { PosSample, TrackStatus } from '../core/types'
import type { Comparison } from './compare'

export interface Caveat {
  /** 'unfair': do not read this as driver against driver. 'note': bear in mind. */
  level: 'unfair' | 'note'
  text: string
}

/** Laps of extra wear that make tyres a different matter, and that are worth a mention. */
const TYRE_GAP_LAPS = 8
const TYRE_NOTE_LAPS = 4
const CLOSE_AHEAD_S = 1
const LOOKS = 24

/** Share of the lap a car spent within a second of a car ahead, and which car that mostly was. */
export function traffic(engine: Engine, code: string, t0: number, t1: number): { share: number; behind: string | null } {
  const L = engine.race.track.lengthM
  const me = {} as PosSample
  const them = {} as PosSample
  const seen = new Map<string, number>()
  let near = 0
  let n = 0
  for (let k = 0; k < LOOKS; k++) {
    const t = t0 + ((k + 0.5) / LOOKS) * (t1 - t0)
    if (!engine.pos(code, t, me)) continue
    n++
    let best: { code: string; gap: number } | null = null
    for (const d of engine.race.drivers) {
      if (d.code === code || !engine.pos(d.code, t, them) || them.inPit) continue
      const ahead = (((them.s - me.s) % L) + L) % L
      if (ahead > 250 || ahead < 1) continue
      // How long ago that car was here, whatever lap it is on.
      const when = engine.timeAt(d.code, them.progress - ahead / L)
      if (when != null && t - when <= CLOSE_AHEAD_S && (!best || t - when < best.gap)) best = { code: d.code, gap: t - when }
    }
    if (!best) continue
    near++
    seen.set(best.code, (seen.get(best.code) ?? 0) + 1)
  }
  const behind = [...seen].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null
  return { share: n ? near / n : 0, behind }
}

const FLAG: Partial<Record<TrackStatus, string>> = { yellow: 'a yellow flag', sc: 'the safety car', vsc: 'the virtual safety car', red: 'a red flag' }

export function caveats(engine: Engine, c: Comparison, names: [string, string], surnameOf: (code: string) => string, until: number): Caveat[] {
  const out: Caveat[] = []
  const add = (level: Caveat['level'], text: string) => out.push({ level, text })
  const sides = [c.a, c.b] as const
  const own = c.a.code === c.b.code
  const span = sides.map((x) => [x.row.tStart, Math.min(until, x.row.tEnd ?? until)] as const)
  const which = (hit: boolean[]) => (hit[0] && hit[1] ? 'both' : hit[0] ? names[0] : names[1])

  if (sides.some((x) => x.lap === 1)) add('unfair', own ? 'Lap 1 begins from a standing start.' : 'Lap 1 begins from a standing start, from different places on the grid.')
  // An in-lap ends in the pit lane: that is only known once the car has turned in.
  const stopIn = sides.map((x) => x.row.pitIn && engine.race.pits.some((p) => p.d === x.code && p.lap === x.lap && p.tIn <= until))
  const stopOut = sides.map((x) => x.row.pitOut)
  for (const [hit, what] of [[stopIn, 'into'], [stopOut, 'out of']] as const) {
    if (!hit.some(Boolean)) continue
    const who = which([...hit])
    add('unfair', who === 'both' ? `Both came ${what} the pits on ${own ? 'these laps' : 'this lap'}.` : `${who} came ${what} the pits on this lap.`)
  }
  const flags = new Set<TrackStatus>()
  for (const s of engine.race.status) if (s.status !== 'green' && span.some(([t0, t1]) => s.t0 < t1 && s.t1 > t0)) flags.add(s.status)
  const shown = (['red', 'sc', 'vsc', 'yellow'] as const).filter((f) => flags.has(f)).slice(0, 2)
  if (shown.length) add('unfair', `Part of this was driven under ${shown.map((f) => FLAG[f]).join(' and ')}.`)

  sides.forEach((x, i) => {
    if (x.lap === 1) return
    const tr = traffic(engine, x.code, span[i][0], span[i][1])
    if (tr.share < 0.4 || !tr.behind) return
    const who = tr.behind === (i ? c.a.code : c.b.code) && !own ? names[i ? 0 : 1] : surnameOf(tr.behind)
    add('note', `${names[i]} was within a second of ${who} ahead for ${tr.share > 0.85 ? 'nearly all' : tr.share > 0.6 ? 'most' : 'about half'} of ${c.complete ? 'the lap' : 'it so far'}.`)
  })

  const { compound: ca, tyreAge: aa } = c.a.row
  const { compound: cb, tyreAge: ab } = c.b.row
  const tyre = (k: NonNullable<typeof ca>) => tyreInfo(k, engine.race.season).name.toLowerCase()
  if (ca && cb && ca !== cb) add('unfair', `Different tyres: ${names[0]} on ${tyre(ca)}, ${names[1]} on ${tyre(cb)}.`)
  else if (aa != null && ab != null && Math.abs(aa - ab) >= TYRE_NOTE_LAPS) {
    add(Math.abs(aa - ab) >= TYRE_GAP_LAPS ? 'unfair' : 'note', `${names[aa < ab ? 0 : 1]} had tyres ${Math.abs(aa - ab)} laps newer.`)
  }
  if (own && Math.abs(c.a.lap - c.b.lap) >= 5) add('note', 'The car burns fuel and gets lighter, so later laps tend to be quicker.')
  if (Math.max(c.a.guessed, c.b.guessed) > 0.2) add('note', 'Some places on this lap are estimated, so read the corners with care.')
  // Unfair first: that is the line the viewer must not miss.
  return out.sort((p, q) => Number(q.level === 'unfair') - Number(p.level === 'unfair'))
}
