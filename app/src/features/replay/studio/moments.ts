// Turns "now" into a note or a journey step. The words it writes state only what the timing data shows.
import type { Engine } from '../core/engine'
import { fmtClock, surname } from '../core/format'
import { startOf } from '../core/start'
import type { CameraView, Journey, JourneyStep, Moment, RaceData, ReplayClock } from '../core/types'
import { TITLE_MAX, type StudioNote } from './schema'

export const REACTION_DEFAULT = 4
export const REACTION_MAX = 15
/** How long a clip runs when no end has been set. */
const CLIP_S = 12
/** A step opens this long before its moment, so the viewer sees it coming. */
const LEAD_S = 8

export const round1 = (t: number) => Math.round(t * 10) / 10
export const newId = (kind: 'note' | 'journey') => `${kind}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`
const clamp = (race: RaceData, t: number) => round1(Math.min(race.tEnd, Math.max(race.tStart, t)))

/** "1:06:40.5" */
export function fmtT(t: number): string {
  const r = Math.round(Math.abs(t) * 10)
  return `${t < 0 && r ? '−' : ''}${fmtClock(Math.floor(r / 10))}.${r % 10}`
}
export const fmtLength = (s: number) => (s < 60 ? `${Math.round(s)} s` : `${Math.floor(Math.round(s) / 60)} min ${String(Math.round(s) % 60).padStart(2, '0')} s`)

export const nameOf = (race: RaceData, code: string) => surname(race.drivers.find((d) => d.code === code)?.name ?? code)

/** When the thing happened: a person presses a moment after it. Paused, the playhead is where they want it. */
export function pinTime(race: RaceData, clock: ReplayClock, reaction: number): number {
  return clamp(race, clock.now() - (clock.playing() ? reaction * clock.speed() : 0))
}

export function placeOf(engine: Engine, s: number | null | undefined): string | null {
  const { corners, lengthM } = engine.race.track
  if (s == null || !corners.length) return null
  let best = corners[0]
  let d = Infinity
  for (const c of corners) {
    const x = Math.abs(c.s - s)
    const y = Math.min(x, lengthM - x)
    if (y < d) { d = y; best = c }
  }
  return `${d < 120 ? 'At' : 'Near'} Turn ${best.number}${best.letter}`
}

type Started = Pick<RaceData, 'moments'>
export const lapName = (race: Started, t: number, lap: number | null) => (t < 0 || lap == null ? startOf(race).waiting : `Lap ${lap}`)
/** The same in a tight spot: "Grid", "L35". */
export const lapShort = (race: Started, t: number, lap: number | null) => (t < 0 || lap == null ? startOf(race).place : `L${lap}`)

export interface Context { lap: number | null; s: number | null; title: string; body: string; order: string[] }

/** Lap, place on track and running order around one driver. */
export function contextAt(engine: Engine, driver: string | undefined, t: number): Context {
  const { race } = engine
  const rows = engine.order(t)
  const order = rows.filter((r) => !r.retired).map((r) => r.code)
  const raceLap = t < 0 ? null : engine.raceLapAt(t)
  if (!driver) return { lap: raceLap, s: null, title: lapName(race, t, raceLap), body: '', order }
  const i = rows.findIndex((r) => r.code === driver)
  const me = rows[i]
  // A car that has stopped has no lap of its own any more.
  const lap = t < 0 || me?.retired ? raceLap : engine.lapAt(driver, t)
  const p = engine.pos(driver, t)
  const s = p ? round1(p.s) : null
  const bits: string[] = []
  if (me?.retired) bits.push('Out of the race')
  else if (me) {
    const near: string[] = []
    const ahead = rows[i - 1]
    const behind = rows[i + 1]
    if (t > 0 && ahead && me.gapAhead != null) near.push(`${me.gapAhead.toFixed(1)} s behind ${nameOf(race, ahead.code)}`)
    if (t > 0 && behind && !behind.retired && behind.gapAhead != null) near.push(`${behind.gapAhead.toFixed(1)} s ahead of ${nameOf(race, behind.code)}`)
    bits.push([`P${me.pos}`, near.join(' and ')].filter(Boolean).join(', '))
    if (me.inPit) bits.push('In the pit lane')
    else if (t > 0) { const place = placeOf(engine, s); if (place) bits.push(place) }
  }
  return { lap, s, title: `${nameOf(race, driver)}, ${lapName(race, t, lap).toLowerCase()}`, body: bits.map((b) => `${b}.`).join(' '), order }
}

export function makePin(engine: Engine, driver: string, t: number): StudioNote {
  const c = contextAt(engine, driver, t)
  return {
    id: newId('note'), draft: true, t, tEnd: clamp(engine.race, t + CLIP_S), lap: c.lap, kind: 'note', title: c.title, body: c.body, drivers: [driver],
    importance: 3, origin: 'curated', ...(c.s != null ? { s: c.s } : {}),
  }
}

/** The capture box: the first line is the title, the rest is the text. Emptied, the note is a bare pin again. */
export function withText(engine: Engine, n: StudioNote, text: string): StudioNote {
  const [first, ...rest] = text.replace(/^\s+/, '').split('\n')
  const title = first.trim().slice(0, TITLE_MAX)
  if (!title) {
    const c = contextAt(engine, n.drivers[0], n.t)
    return { ...n, draft: true, title: c.title, body: c.body }
  }
  // A long first line loses nothing: what does not fit the title goes to the text.
  const over = first.trim().slice(TITLE_MAX)
  return { ...n, draft: undefined, title, body: [over, ...rest].join('\n').trim() }
}

/** Move a note, with everything that depends on when it happened. The words follow only while they are the automatic ones. */
export function moveNote(engine: Engine, n: StudioNote, to: number): StudioNote {
  const t = clamp(engine.race, to)
  const was = contextAt(engine, n.drivers[0], n.t)
  const c = contextAt(engine, n.drivers[0], t)
  return {
    ...n, t, tEnd: clamp(engine.race, t + (n.tEnd - n.t)), lap: c.lap, s: c.s ?? undefined,
    title: n.title === was.title ? c.title : n.title, body: n.body === was.body ? c.body : n.body,
  }
}

export function withDrivers(engine: Engine, n: StudioNote, drivers: string[]): StudioNote {
  const was = contextAt(engine, n.drivers[0], n.t)
  const c = contextAt(engine, drivers[0], n.t)
  return { ...n, drivers, lap: c.lap, s: c.s ?? undefined, title: n.title === was.title ? c.title : n.title, body: n.body === was.body ? c.body : n.body }
}

// ---- journeys

export function stepFromMoment(race: RaceData, m: Moment, view: CameraView, fallback: string): JourneyStep {
  return { t: clamp(race, m.t - LEAD_S), tEnd: Math.max(m.tEnd, m.t), driver: m.drivers[0] ?? fallback, view, speed: 1, caption: m.title, momentId: m.id }
}
export function stepHere(race: RaceData, from: number, to: number, driver: string, view: CameraView, speed: number): JourneyStep {
  const [a, b] = from <= to ? [from, to] : [to, from]
  return { t: clamp(race, a), tEnd: clamp(race, b), driver, view, speed, caption: '' }
}
/** Seconds of watching, at each step's own speed. */
export const watchTime = (j: Pick<Journey, 'steps'>) => j.steps.reduce((sum, s) => sum + Math.max(0, s.tEnd - s.t) / s.speed, 0)

export function move<T>(list: T[], from: number, to: number): T[] {
  if (to < 0 || to >= list.length || from === to) return list
  const out = [...list]
  out.splice(to, 0, ...out.splice(from, 1))
  return out
}

// ---- spoilers

const plain = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
const WIN = /\b(wins?|won|winner|winning|victory|victories|victorious|triumphs?|champions?|first place|takes the (flag|win))\b/
const RESULT = /\b(podium|(finish(es|ed)?|ends? up|comes? home|ended) (in )?(p ?\d+|\d+(st|nd|rd|th)|first|second|third|last)|final result)\b/
const OUT = /\b(retire[sd]?|retirement|dnf|crash(es|ed)?( out)?|out of the race|blows? up|engine fails?|did not finish|does not finish)\b/

/** Simple giveaways only. It cannot catch everything, so it is shown as a hint. */
export function giveaways(race: RaceData, text: string): string[] {
  const words = plain(text)
  if (!words.trim()) return []
  const names = (codes: RaceData['drivers']) => codes.filter((d) => [d.code, surname(d.name)].some((n) => new RegExp(`(^|[^a-z0-9])${plain(n).replace(/[^a-z0-9 ]/g, '.')}($|[^a-z0-9])`).test(words)))
  const out: string[] = []
  const named = names(race.drivers)
  if (WIN.test(words)) {
    const winner = named.find((d) => d.finish === 1)
    out.push(winner ? `Names ${surname(winner.name)} beside a word about winning` : 'Talks about winning')
  }
  if (RESULT.test(words)) out.push('Talks about a finishing place')
  const lost = OUT.test(words) ? named.find((d) => d.retiredT != null) : undefined
  if (lost) out.push(`Says ${surname(lost.name)} does not finish`)
  return out
}
