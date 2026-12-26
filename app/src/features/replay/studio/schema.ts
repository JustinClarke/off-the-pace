// The shape of content/<raceId>.json. Shared by the panel and the dev-server plugin, so both agree on what may be written.
import type { CameraView, Journey, JourneyStep, Moment, MomentKind, RaceNotes } from '../core/types.ts'

/** `draft` is only ever true or absent: a pin not written up yet, or a journey still being built. Files from before it load as finished. */
export type StudioNote = Moment & { draft?: true }
export interface StudioDoc extends RaceNotes { notes: StudioNote[] }

export const RACE_ID = /^\d{4}_\d{1,2}$/
export const API = '/__replay-studio/notes/'
export const CHANGED = 'replay-studio:changed'
export const MAX_BYTES = 1_000_000
export const TITLE_MAX = 160
export const TEXT_MAX = 4000
export const URL_MAX = 2000

export const KINDS: Record<MomentKind, string> = {
  note: 'Note', start: 'Start', pass: 'Pass', 'lead-change': 'Lead change', battle: 'Battle', pit: 'Pit stop', 'safety-car': 'Safety car',
  'red-flag': 'Red flag', retirement: 'Retirement', 'fastest-lap': 'Fastest lap', weather: 'Weather', finish: 'Finish',
}
export const VIEW_NAMES: Record<CameraView, string> = { onboard: 'Onboard', chase: 'Chase', heli: 'Helicopter', map: 'Map' }
export const JOURNEY_KINDS: Record<Journey['kind'], string> = { story: 'The story', driver: 'One driver', battle: 'A battle', strategy: 'Strategy' }

export const UNTITLED = 'Untitled journey'

/** What a journey still needs before viewers may see it; null when it is ready. A draft may lack all of it, even steps. */
export function journeyNeeds(j: Journey): string | null {
  if (!j.steps.length) return 'Add a step first'
  return !j.title.trim() || j.title === UNTITLED ? 'Give it a title first' : null
}

export const emptyDoc = (raceId: string): StudioDoc => ({ raceId, notes: [], journeys: [] })

// ---- one key order, whatever order the edits came in, so a git diff shows only what changed

export function cleanNote(n: StudioNote): StudioNote {
  return {
    id: n.id, ...(n.draft ? { draft: true as const } : {}), t: n.t, tEnd: n.tEnd, lap: n.lap, kind: n.kind, title: n.title, body: n.body, drivers: n.drivers,
    importance: n.importance, origin: 'curated', ...(n.s != null ? { s: n.s } : {}), ...(n.source ? { source: n.source } : {}),
  }
}
const cleanStep = (s: JourneyStep): JourneyStep => ({
  t: s.t, tEnd: s.tEnd, driver: s.driver, view: s.view, speed: s.speed, caption: s.caption, ...(s.momentId ? { momentId: s.momentId } : {}),
})
export const cleanJourney = (j: Journey): Journey => ({
  id: j.id, ...(j.draft ? { draft: true as const } : {}), title: j.title, hook: j.hook, driver: j.driver, kind: j.kind, steps: j.steps.map(cleanStep), origin: 'curated',
})

export const cleanDoc = (d: StudioDoc): StudioDoc => ({
  raceId: d.raceId,
  notes: d.notes.map(cleanNote).sort((a, b) => a.t - b.t || (a.id < b.id ? -1 : 1)),
  journeys: d.journeys.map(cleanJourney),
})
export const serialise = (d: StudioDoc) => `${JSON.stringify(cleanDoc(d), null, 2)}\n`

// ---- checks

const ID = /^[\w-]{1,80}$/
const CODE = /^[A-Z0-9]{2,4}$/
const T_LIMIT = 36_000
const NOTE_KEYS = new Set(['id', 'draft', 't', 'tEnd', 'lap', 'kind', 'title', 'body', 'drivers', 'importance', 'origin', 's', 'source'])
const JOURNEY_KEYS = new Set(['id', 'draft', 'title', 'hook', 'driver', 'kind', 'steps', 'origin'])
const STEP_KEYS = new Set(['t', 'tEnd', 'driver', 'view', 'speed', 'caption', 'momentId'])

export function isWebLink(text: string): boolean {
  if (text.length > URL_MAX) return false
  try {
    return ['http:', 'https:'].includes(new URL(text).protocol)
  } catch {
    return false
  }
}

const has = (o: object, k: string) => Object.prototype.hasOwnProperty.call(o, k)
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
const isT = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && Math.abs(v) <= T_LIMIT
const isText = (v: unknown, max: number): v is string => typeof v === 'string' && v.length <= max

/** What is wrong with this document, in plain words; null when it may be saved. */
export function problemWith(doc: unknown, raceId: string): string | null {
  if (!isObj(doc)) return 'It is not a notes file'
  if (doc.raceId !== raceId) return `It is for race "${String(doc.raceId)}", not "${raceId}"`
  if (!Array.isArray(doc.notes) || !Array.isArray(doc.journeys)) return 'It needs a list of notes and a list of journeys'
  const extra = Object.keys(doc).find((k) => !['raceId', 'notes', 'journeys'].includes(k))
  if (extra) return `It has an unknown field "${extra}"`
  const ids = new Set<string>()
  const common = (v: unknown, keys: Set<string>, name: string): string | null => {
    if (!isObj(v)) return `${name} is not an entry`
    const odd = Object.keys(v).find((k) => !keys.has(k))
    if (odd) return `${name} has an unknown field "${odd}"`
    if ('id' in v || keys !== STEP_KEYS) {
      if (typeof v.id !== 'string' || !ID.test(v.id)) return `${name} has no usable id`
      if (ids.has(v.id)) return `Two entries share the id "${v.id}"`
      ids.add(v.id)
      if (v.origin !== 'curated') return `${name} must have origin "curated"`
    }
    return null
  }
  const span = (v: Record<string, unknown>, name: string) =>
    !isT(v.t) || !isT(v.tEnd) ? `${name} needs a start and an end in seconds` : v.tEnd < v.t ? `${name} ends before it starts` : null

  for (const [i, n] of doc.notes.entries()) {
    const name = `Note ${i + 1}`
    const bad = common(n, NOTE_KEYS, name) ?? span(n, name)
    if (bad) return bad
    if (n.draft !== undefined && n.draft !== true) return `${name}: draft can only be true`
    if (n.lap !== null && !(Number.isInteger(n.lap) && (n.lap as number) >= 0)) return `${name} has a bad lap`
    if (typeof n.kind !== 'string' || !has(KINDS, n.kind)) return `${name} has an unknown kind`
    if (!isText(n.title, TITLE_MAX) || !n.title.trim()) return `${name} needs a title of up to ${TITLE_MAX} characters`
    if (!isText(n.body, TEXT_MAX)) return `${name} has text over ${TEXT_MAX} characters`
    if (!Array.isArray(n.drivers) || n.drivers.length > 30 || !n.drivers.every((d: unknown) => typeof d === 'string' && CODE.test(d))) return `${name} has a bad driver list`
    if (!Number.isInteger(n.importance) || (n.importance as number) < 1 || (n.importance as number) > 5) return `${name} needs an importance from 1 to 5`
    if (n.s !== undefined && n.s !== null && !(typeof n.s === 'number' && Number.isFinite(n.s))) return `${name} has a bad place on track`
    if (n.source !== undefined && !(typeof n.source === 'string' && isWebLink(n.source))) return `${name} has a source that is not a web link`
  }
  for (const [i, j] of doc.journeys.entries()) {
    const name = `Journey ${i + 1}`
    const bad = common(j, JOURNEY_KEYS, name)
    if (bad) return bad
    if (j.draft !== undefined && j.draft !== true) return `${name}: draft can only be true`
    if (!isText(j.title, TITLE_MAX) || !j.title.trim()) return `${name} needs a title of up to ${TITLE_MAX} characters`
    if (!isText(j.hook, TEXT_MAX)) return `${name} has a bad hook`
    if (j.driver !== null && !(typeof j.driver === 'string' && CODE.test(j.driver))) return `${name} has a bad driver`
    if (typeof j.kind !== 'string' || !has(JOURNEY_KINDS, j.kind)) return `${name} has an unknown kind`
    if (!Array.isArray(j.steps)) return `${name} needs a list of steps`
    if (j.steps.length > 200) return `${name} has more than 200 steps`
    // Being built, it may be empty. Finished, it must have something to play.
    if (!j.steps.length && !j.draft) return `${name} needs at least one step, or must be a draft`
    for (const [k, s] of j.steps.entries()) {
      const step = `${name}, step ${k + 1}`
      const wrong = common(s, STEP_KEYS, step) ?? span(s, step)
      if (wrong) return wrong
      if (typeof s.driver !== 'string' || !CODE.test(s.driver)) return `${step} has a bad driver`
      if (typeof s.view !== 'string' || !has(VIEW_NAMES, s.view)) return `${step} has an unknown view`
      if (typeof s.speed !== 'number' || !(s.speed > 0 && s.speed <= 30)) return `${step} has a bad speed`
      if (!isText(s.caption, TEXT_MAX)) return `${step} has a bad caption`
      if (s.momentId !== undefined && !(typeof s.momentId === 'string' && ID.test(s.momentId))) return `${step} points at a bad moment`
    }
  }
  return null
}
