// Turns a comparison into plain sentences. Nothing here is fixed text about a race: every name and number is worked out.
import { CORNER_CLOSE_S, decisive, type Cause, type Comparison, type ZoneGain } from './compare'

export type Names = [string, string]

export const secs = (s: number, dp = 3) => Math.abs(s).toFixed(dp)
/** Corner gains carry an error of several hundredths, so a third decimal would be pretence. */
export const gainText = (s: number) => secs(s, 2)
/** Metres come from quarter-second samples: to the nearest five, and only "about". */
const metres = (m: number) => `about ${Math.max(5, Math.round(m / 5) * 5)} m`
/** Numbers stay on the same line as their unit. */
const glue = (s: string) => s.replace(/(\d) (s|m|km\/h)\b/g, '$1\u00a0$2')
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)

export interface Headline { lead: string; tail: string; where: string }

/** "at Turn 1", "at Turns 6 and 7", "on the run to Turn 1" */
export const placeOf = (z: ZoneGain) => `${z.corners.length ? 'at' : 'on'} ${z.label}`

const pitWay = (z: ZoneGain) => (z.fromM === 0 ? 'coming out of' : 'coming into')

const HOW: Record<Exclude<Cause['kind'], 'lift'>, string> = {
  brake: 'by braking later',
  mid: 'by carrying more speed through the slowest part',
  throttle: 'by getting back on the throttle earlier',
  drs: 'with DRS open',
  straight: 'with more speed down the straight',
  in: 'with more speed on the way in',
  out: 'with more speed on the way out',
}

export function headline(c: Comparison, names: Names): Headline {
  const said = whereText(c, names)
  const where = said && glue(said)
  if (c.winner == null) {
    if (c.complete && Math.abs(c.diffS) < 0.0005) return { lead: 'Dead level', tail: '', where: where ?? 'The two laps took the same time, to the thousandth.' }
    return { lead: 'Too close', tail: 'to call', where: where ?? `Less than ${gainText(c.closeS)} s between them so far.` }
  }
  // An official difference is exact to the thousandth. One read from the samples is not.
  const by = c.official ? secs(c.diffS) : gainText(c.diffS)
  return { lead: names[c.winner], tail: `${c.complete ? 'by' : 'ahead by'} ${by} s`, where: where ?? '' }
}

function whereText(c: Comparison, names: Names): string | null {
  if (!c.a.hasCar || !c.b.hasCar) return 'There is no speed or pedal data for one of these cars, so where it was won cannot be told.'
  if (!c.zones.length) return c.complete ? null : 'Neither corner nor straight is complete yet.'
  const top = decisive(c, 99)
  const limit = gainText(c.closeS)
  if (!top.length) return c.winner == null && !c.complete ? null : `No one place decided it. Every gain was under ${limit} s, too close to call.`
  if (c.winner == null) {
    const z = top[0]
    const back = top.find((x) => x.winner !== z.winner)
    return `${names[z.winner!]} gained ${gainText(z.gainS)} s ${placeOf(z)}${back ? `, and ${names[back.winner!]} ${gainText(back.gainS)} s ${placeOf(back)}` : ', and it came back elsewhere'}.`
  }
  const mine = top.find((z) => z.winner === c.winner)
  const theirs = top.find((z) => z.winner !== c.winner)
  if (!mine) return `No one place won it: ${names[c.winner]}’s gains were each under ${limit} s. ${names[c.winner ? 0 : 1]} gained ${gainText(theirs!.gainS)} s ${placeOf(theirs!)}.`
  const cause = mine.causes[0]?.kind
  const how = cause === 'lift' ? `, with ${names[mine.winner ? 0 : 1]} off the throttle on the way out` : mine.pit != null ? `, with ${names[mine.pit]} ${pitWay(mine)} the pits` : cause ? `, ${HOW[cause]}` : ''
  const first = `The biggest gain came ${placeOf(mine)}: ${gainText(mine.gainS)} s${how}.`
  return theirs ? `${first} ${names[theirs.winner!]} gained ${gainText(theirs.gainS)} s ${placeOf(theirs)}.` : first
}

const PART: Record<Exclude<Cause['kind'], 'lift'>, (by: number) => string> = {
  brake: (by) => `braked ${metres(by)} later`,
  mid: (by) => `carried ${Math.round(by)} km/h more through the slowest part`,
  throttle: (by) => `was back on the throttle ${metres(by)} earlier`,
  drs: (by) => `had DRS open and averaged ${Math.round(by)} km/h more down the straight`,
  straight: (by) => `averaged ${Math.round(by)} km/h more down the straight`,
  in: (by) => `averaged ${Math.round(by)} km/h more on the way in`,
  out: (by) => `averaged ${Math.round(by)} km/h more on the way out`,
}
const PART_RUN: Partial<typeof PART> = {
  drs: (by) => `had DRS open and averaged ${Math.round(by)} km/h more`,
  straight: (by) => `averaged ${Math.round(by)} km/h more`,
}

/** One sentence for one corner. With no cause the data can back, it says only that. */
export function cornerSentence(z: ZoneGain, names: Names): string {
  if (z.pit != null) return `${names[z.pit]} was ${pitWay(z)} the pits here.`
  if (z.causes.length === 2 && z.causes.every((k) => k.kind === 'in' || k.kind === 'out')) return 'Was faster on the way in and on the way out.'
  const said = z.causes.slice(0, 2)
  const parts = said.flatMap((k) => (k.kind === 'lift' ? [] : [((z.apexM == null ? PART_RUN[k.kind] : undefined) ?? PART[k.kind])(k.by)]))
  // The one reason that belongs to the other car gets its own sentence, so nobody reads it as the winner's.
  if (parts.length < said.length) return glue([`${names[z.winner ? 0 : 1]} came off the throttle on the way out.`, ...parts.map((p) => `${names[z.winner!]} ${p}.`)].join(' '))
  if (!parts.length) return 'The speed and pedal traces show no single clear reason.'
  return glue(`${cap(parts.join(' and '))}.`)
}

/** For the note under the corner list. */
export const limitText = (c: Comparison) =>
  `Under ${gainText(c.closeS)}\u00a0s in one place is too close to call: cars are measured only about four times a second${c.closeS > CORNER_CLOSE_S + 0.005 ? ', and these two laps less exactly than most' : ''}.`
