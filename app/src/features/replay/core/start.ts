// How the race got under way. t = 0 is not always lights out, so nothing on screen may assume it is: ask here.
import type { RaceData } from './types'

export type StartKind = 'lights' | 'pit-lane' | 'unknown'

export interface StartWords {
  kind: StartKind
  /** What happens at t = 0, as a heading: "Lights out". */
  title: string
  /** Goes before a countdown in seconds: "Lights out in 12". */
  countdown: string
  /** What to wait for when matching the replay to a video: "Press when ...". */
  cue: string
  /** Where the cars are before t = 0, as a heading, and the same in one word. */
  waiting: string
  place: string
}

const WORDS: Record<StartKind, StartWords> = {
  lights: { kind: 'lights', title: 'Lights out', countdown: 'Lights out in', cue: 'the lights go out', waiting: 'On the grid', place: 'Grid' },
  'pit-lane': { kind: 'pit-lane', title: 'The cars leave the pit lane', countdown: 'Cars leave the pit lane in', cue: 'the first car leaves the pit lane', waiting: 'Before the start', place: 'Start' },
  unknown: { kind: 'unknown', title: 'The race starts', countdown: 'The race starts in', cue: 'the race starts', waiting: 'Before the start', place: 'Start' },
}

/** The exporter titles the start moment by what its source shows. Any other wording claims nothing about lights. */
export function startOf(race: Pick<RaceData, 'moments'>): StartWords {
  const m = race.moments.find((x) => x.kind === 'start' && Math.abs(x.t) < 5)
  if (m?.title === WORDS.lights.title) return WORDS.lights
  if (m?.title === WORDS['pit-lane'].title) return WORDS['pit-lane']
  return WORDS.unknown
}
