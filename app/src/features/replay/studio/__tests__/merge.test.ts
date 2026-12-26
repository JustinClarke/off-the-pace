import { describe, expect, it } from 'vitest'
import { mergeDocs, sameDoc } from '../merge'
import type { Journey } from '../../core/types'
import { emptyDoc, problemWith, type StudioDoc, type StudioNote } from '../schema'

const note = (id: string, p: Partial<StudioNote> = {}): StudioNote => ({ id, t: 10, tEnd: 20, lap: 1, kind: 'note', title: `Test ${id}`, body: '', drivers: ['AAA'], importance: 3, origin: 'curated', ...p })
const doc = (...notes: StudioNote[]): StudioDoc => ({ ...emptyDoc('2000_1'), notes })
const by = (d: StudioDoc, id: string) => d.notes.find((n) => n.id === id)

describe('mergeDocs', () => {
  it('keeps new notes from both sides', () => {
    const r = mergeDocs(doc(note('a')), doc(note('a'), note('b')), doc(note('a'), note('c')))
    expect(r.doc.notes.map((n) => n.id).sort()).toEqual(['a', 'b', 'c'])
    expect(r).toMatchObject({ incoming: 1, conflicts: 0 })
  })
  it('joins edits to different fields of one note', () => {
    const r = mergeDocs(doc(note('a')), doc(note('a', { title: 'Mine' })), doc(note('a', { body: 'Theirs' })))
    expect(by(r.doc, 'a')).toMatchObject({ title: 'Mine', body: 'Theirs' })
    expect(r.conflicts).toBe(0)
  })
  it('keeps both versions when the same field changed twice', () => {
    const r = mergeDocs(doc(note('a')), doc(note('a', { title: 'Mine' })), doc(note('a', { title: 'Theirs' })))
    expect(by(r.doc, 'a')!.title).toBe('Mine')
    expect(by(r.doc, 'a-v2')).toMatchObject({ title: 'Theirs', draft: true })
    expect(r.conflicts).toBe(1)
  })
  it('honours a deletion, unless the other side edited the note', () => {
    expect(mergeDocs(doc(note('a')), doc(), doc(note('a'))).doc.notes).toEqual([])
    expect(mergeDocs(doc(note('a')), doc(note('a')), doc()).doc.notes).toEqual([])
    expect(mergeDocs(doc(note('a')), doc(), doc(note('a', { body: 'x' }))).doc.notes).toHaveLength(1)
    expect(mergeDocs(doc(note('a')), doc(note('a', { body: 'x' })), doc()).doc.notes).toHaveLength(1)
  })
  it('moves start and end together, so a merge cannot make a note end before it starts', () => {
    const r = mergeDocs(doc(note('a')), doc(note('a', { body: 'x' })), doc(note('a', { t: 500, tEnd: 510 })))
    expect(by(r.doc, 'a')).toMatchObject({ t: 500, tEnd: 510, body: 'x' })
  })
  it('is quiet when both sides are the same', () => {
    const d = doc(note('a'), note('b'))
    const r = mergeDocs(emptyDoc('2000_1'), d, d)
    expect(sameDoc(r.doc, d)).toBe(true)
    expect(r).toMatchObject({ incoming: 0, conflicts: 0 })
  })
})

describe('mergeDocs, journeys', () => {
  const step = { t: 1, tEnd: 5, driver: 'AAA', view: 'map' as const, speed: 1, caption: '' }
  const trip = (p: Partial<Journey> = {}): StudioDoc => ({ ...emptyDoc('2000_1'), journeys: [{ id: 'j', draft: true, title: 'Test j', hook: '', driver: null, kind: 'story', steps: [step], origin: 'curated', ...p }] })
  const done = { draft: undefined }
  const merged = (base: StudioDoc, mine: StudioDoc, theirs: StudioDoc) => {
    const r = mergeDocs(base, mine, theirs)
    expect(problemWith(r.doc, '2000_1')).toBeNull()
    return { ...r, list: r.doc.journeys }
  }

  it('stays a draft when neither side finished it', () => {
    expect(merged(trip(), trip({ title: 'Mine' }), trip({ hook: 'Theirs' })).list).toMatchObject([{ draft: true, title: 'Mine', hook: 'Theirs' }])
  })
  it('takes finishing, and going back to draft, from either side', () => {
    for (const [a, b] of [[trip(done), trip({ hook: 'x' })], [trip({ hook: 'x' }), trip(done)]]) {
      const r = merged(trip(), a, b)
      expect(r.conflicts).toBe(0)
      expect(r.list[0]).not.toHaveProperty('draft')
      expect(r.list[0].hook).toBe('x')
    }
    for (const [a, b] of [[trip(), trip({ ...done, hook: 'x' })], [trip({ ...done, hook: 'x' }), trip()]]) {
      expect(merged(trip(done), a, b).list).toMatchObject([{ draft: true, hook: 'x' }])
    }
  })
  it('keeps the other version of a conflict as a draft, even when it was finished', () => {
    const r = merged(trip(done), trip({ ...done, title: 'Mine' }), trip({ ...done, title: 'Theirs' }))
    expect(r.conflicts).toBe(1)
    expect(r.list[0]).not.toHaveProperty('draft')
    expect(r.list[1]).toMatchObject({ id: 'j-v2', title: 'Theirs', draft: true })
  })
  it('goes back to draft when one side finished it and the other emptied it', () => {
    expect(merged(trip(), trip(done), trip({ steps: [] })).list).toMatchObject([{ draft: true, steps: [] }])
  })
})
