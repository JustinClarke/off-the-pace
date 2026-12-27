// What to say about a lap. Good news first, if there is any; never praise that the times do not bear out.
import { fmtGap, fmtLapTime, surname } from '../../replay/core/format'
import type { Outcome } from '../core/book'
import type { LapResult } from '../core/lap'
import type { Attempt } from '../core/practice'
import { headlines, type ZoneResult } from '../core/review'
import type { ChaseMode } from '../core/store'
import type { Medal } from '../core/targets'
import type { CornerNote, GhostInfo, InputDevice } from '../core/types'
import { BINDINGS } from '../input'

export interface Done { n: number; result: LapResult; outcome: Outcome; review: ZoneResult[]; /** Who was being chased, as in "ahead of ...". */ who: string; /** What the coach saw, corner by corner. The last corner's may come just after the line. */ notes: CornerNote[]; /** The medal this lap has just earned. */ won?: Medal | null }
export interface Moment { kind: 'best' | 'good' | 'plain'; head: string; time: string; foot: string }

export const WHY: Record<NonNullable<LapResult['why']>, string> = {
  off: 'All four wheels off the track',
  cut: 'Part of the lap was missed',
  recover: 'The car was put back on the track',
}
/** Under this a difference is not worth a word. */
const SMALL = 0.01
const secs = (s: number, dp = 3) => `${Math.abs(s).toFixed(dp)}\u00a0s`

export const whoText = (mode: ChaseMode, name: string | undefined) => (mode === 'driver' && name ? surname(name) : mode === 'last' ? 'your last lap' : 'your best')

/** The real driver to offer first: the slowest who is still quicker than the player, or the slowest of all to begin with. */
export function fairDriver(ghosts: GhostInfo[], bestS: number | null): string {
  if (bestS == null) return ghosts[ghosts.length - 1].driver
  const ahead = ghosts.filter((g) => g.timeS < bestS)
  return (ahead[ahead.length - 1] ?? ghosts[0]).driver
}

export function gapText(gapS: number, who: string): string {
  if (Number.isNaN(gapS)) return ''
  if (Math.abs(gapS) < 0.0005) return `Level with ${who}`
  if (/^(your|the) /.test(who)) return gapS < 0 ? `${secs(gapS)} quicker than ${who}` : `${secs(gapS)} off ${who}`
  return `${secs(gapS)} ${gapS > 0 ? 'behind' : 'ahead of'} ${who}`
}

/** The best thing that truly got better on this lap, short and in full; null when nothing did. */
export function improvement(d: Done, sectors = true): { short: string; text: string } | null {
  const o = d.outcome
  if (!o.first && sectors) {
    const i = o.sectorGains.indexOf(Math.max(...o.sectorGains))
    if (o.sectorGains[i] >= SMALL) return { short: `Best sector ${i + 1} yet`, text: `Your best sector ${i + 1} yet, by ${secs(o.sectorGains[i], 2)}.` }
  }
  const g = headlines(d.review).gained
  if (g) return { short: `Quicker in ${g.zone.label.replace('Run to', 'the run to')}`, text: `${g.zone.label}: ${secs(g.lostS, 2)} quicker${o.verdict === 'best' ? '' : ` than ${d.who}`}.${g.why ? ` ${g.why}` : ''}` }
  if (o.verdict && o.verdict !== 'best' && o.prevGapS <= -0.05 && d.who !== 'the lap before') return { short: 'Quicker than the lap before', text: `${secs(o.prevGapS, 2)} quicker than the lap before.` }
  return null
}

/** The few words over the sky as the line goes by. null for a lap that did not count. */
export function momentOf(d: Done): Moment | null {
  const o = d.outcome
  if (!o.verdict) return null
  const time = fmtLapTime(d.result.timeS)
  const gap = gapText(o.gapS, d.who)
  if (o.first) return { kind: 'best', head: 'Lap to beat', time, foot: gap || 'Now find a little more' }
  if (o.verdict === 'best') return { kind: 'best', head: 'Personal best', time, foot: `${secs(o.bestGapS)} quicker` }
  if (o.verdict === 'faster') return { kind: 'good', head: 'Quicker', time, foot: gap }
  const up = improvement(d)
  return { kind: up ? 'good' : 'plain', head: up?.short ?? `Lap ${d.n}`, time, foot: gap }
}

/** An attempt takes seconds, not minutes: "12.345". */
export const tryTime = (s: number) => (s < 59.9995 ? s.toFixed(3) : fmtLapTime(s))

export interface AttemptWords { kind: 'best' | 'plain' | 'void'; head: string; time: string }
/** To be read in under two seconds at speed: two words, or the gap, and the time. */
export function attemptWords(a: Attempt): AttemptWords {
  const time = tryTime(a.timeS)
  if (!a.counted) return { kind: 'void', head: 'Did not count', time }
  if (a.first) return { kind: 'best', head: 'Time to beat', time }
  // A gap that would read 0.000 is not worth its digits.
  const gap = Math.abs(a.gapS) < 0.0005 ? '' : fmtGap(a.gapS, 3)
  if (a.best) return { kind: 'best', head: `New best ${gap}`.trim(), time }
  return { kind: 'plain', head: gap || 'Level', time }
}

/** What to press, by its name on the device in use. Where two keys do the same, the first. */
export function buttonFor(does: string, d: InputDevice): string {
  const b = BINDINGS.find((x) => x.does === does)!
  return d.kind === 'keyboard' ? b.keyboard.split(/,? or /)[0] : d.family === 'xbox' ? b.xbox : b.playstation
}
