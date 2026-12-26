// Three-way merge by id: what this tab changed and what the file changed both survive.
import { cleanDoc, cleanJourney, cleanNote, type StudioDoc, type StudioNote } from './schema'
import type { Journey } from '../core/types'

export interface MergeResult {
  doc: StudioDoc
  /** Entries that came from the other side: new, changed or removed there. */
  incoming: number
  /** Entries both sides changed in the same place. This side's stays; the other's is kept beside it as a copy. */
  conflicts: number
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)

/** Fields that only make sense together. */
const NOTE_PARTS: (keyof StudioNote)[][] = [['t', 'tEnd', 'lap', 's'], ['title', 'draft'], ['body'], ['drivers'], ['kind'], ['importance'], ['source']]
const JOURNEY_PARTS: (keyof Journey)[][] = [['draft'], ['title'], ['hook'], ['driver'], ['kind'], ['steps']]

function mergeList<T extends { id: string }>(base: T[], mine: T[], theirs: T[], parts: (keyof T)[][], copy: (x: T, id: string) => T) {
  const b = new Map(base.map((x) => [x.id, x]))
  const m = new Map(mine.map((x) => [x.id, x]))
  const t = new Map(theirs.map((x) => [x.id, x]))
  const taken = new Set([...b.keys(), ...m.keys(), ...t.keys()])
  const out: T[] = []
  let incoming = 0
  let conflicts = 0
  for (const id of new Set([...m.keys(), ...t.keys()])) {
    const [was, my, their] = [b.get(id), m.get(id), t.get(id)]
    if (my && !their) {
      // Gone from the file. Let it go only if it was not touched here.
      if (was && same(was, my)) incoming++
      else out.push(my)
    } else if (!my && their) {
      // Deleted here, or new there. A deletion never beats an edit made on the other side.
      if (!was) { out.push(their); incoming++ }
      else if (!same(was, their)) { out.push(their); incoming++ }
    } else if (my && their) {
      if (same(my, their)) { out.push(my); continue }
      const merged = { ...my }
      let clash = false
      for (const part of parts) {
        const pick = (x: T | undefined) => part.map((k) => x?.[k] ?? null)
        if (same(pick(my), pick(their))) continue
        if (was && same(pick(was), pick(my))) for (const k of part) merged[k] = their[k]
        else if (!was || !same(pick(was), pick(their))) clash = true
      }
      out.push(merged)
      if (clash) {
        let n = 2
        while (taken.has(`${id}-v${n}`)) n++
        taken.add(`${id}-v${n}`)
        out.push(copy(their, `${id}-v${n}`))
        conflicts++
      } else if (!same(merged, my)) incoming++
    }
  }
  return { list: out, incoming, conflicts }
}

/** One side finished it while the other emptied it: back to a draft, because a finished journey must have a step. */
const settle = (j: Journey): Journey => (j.steps.length ? j : { ...j, draft: true })

export function mergeDocs(base: StudioDoc, mine: StudioDoc, theirs: StudioDoc): MergeResult {
  const [b, m, t] = [cleanDoc(base), cleanDoc(mine), cleanDoc(theirs)]
  const notes = mergeList(b.notes, m.notes, t.notes, NOTE_PARTS, (x, id) => ({ ...x, id, draft: true as const }))
  const journeys = mergeList(b.journeys, m.journeys, t.journeys, JOURNEY_PARTS, (x, id) => ({ ...x, id, draft: true as const }))
  return {
    doc: cleanDoc({ raceId: mine.raceId, notes: notes.list.map(cleanNote), journeys: journeys.list.map(settle).map(cleanJourney) }),
    incoming: notes.incoming + journeys.incoming,
    conflicts: notes.conflicts + journeys.conflicts,
  }
}
export const sameDoc = (a: StudioDoc, b: StudioDoc) => same(cleanDoc(a), cleanDoc(b))
