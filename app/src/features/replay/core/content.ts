// Owner-written notes and journeys, merged over what the data gives.
import type { Journey, Moment, RaceData, RaceNotes } from './types'

const files = import.meta.glob<{ default: RaceNotes }>('../content/*.json')

export async function loadNotes(raceId: string): Promise<RaceNotes | null> {
  const load = files[`../content/${raceId}.json`]
  if (!load) return null
  try {
    return (await load()).default
  } catch {
    return null
  }
}

/**
 * What a viewer sees. A curated entry with the same id replaces the data one, and curated journeys come first.
 * Unfinished work stays out: draft notes, draft journeys, and journeys that have no steps yet.
 */
export function mergeNotes(race: RaceData, notes: RaceNotes | null): RaceData {
  if (!notes) return { ...race, moments: [...race.moments].sort((a, b) => a.t - b.t) }
  const ready = (notes.notes ?? []).filter((m) => !m.draft)
  const readyJourneys = (notes.journeys ?? []).filter((j) => !j.draft && j.steps.length > 0)
  const noteIds = new Set(ready.map((m) => m.id))
  const journeyIds = new Set(readyJourneys.map((j) => j.id))
  const moments: Moment[] = [...race.moments.filter((m) => !noteIds.has(m.id)), ...ready]
  const journeys: Journey[] = [...readyJourneys, ...race.journeys.filter((j) => !journeyIds.has(j.id))]
  return { ...race, moments: moments.sort((a, b) => a.t - b.t), journeys }
}
