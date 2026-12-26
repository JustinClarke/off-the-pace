import { describe, expect, it } from 'vitest'
import type { Journey } from '../../core/types'
import { cleanDoc, emptyDoc, journeyNeeds, problemWith, serialise, UNTITLED, type StudioDoc } from '../schema'

const ID = '2000_1'
const step = { t: 1, tEnd: 5, driver: 'AAA', view: 'map' as const, speed: 1, caption: '' }
const trip = (p: object = {}): Journey => ({ id: 'j', title: 'Test j', hook: '', driver: null, kind: 'story', steps: [step], origin: 'curated', ...p })
const doc = (...journeys: Journey[]): StudioDoc => ({ ...emptyDoc(ID), journeys })

describe('journey drafts', () => {
  it('lets a draft be empty, but not a finished journey', () => {
    expect(problemWith(doc(trip({ draft: true, steps: [] })), ID)).toBeNull()
    expect(problemWith(doc(trip({ draft: true })), ID)).toBeNull()
    expect(problemWith(doc(trip({ steps: [] })), ID)).toMatch(/at least one step/)
  })
  it('refuses any other draft value, and a draft without a list of steps', () => {
    for (const draft of [false, null, 1, 'yes']) expect(problemWith(doc(trip({ draft })), ID)).toMatch(/draft can only be true/)
    expect(problemWith(doc(trip({ draft: true, steps: undefined })), ID)).toMatch(/list of steps/)
  })
  it('still checks the steps of a draft', () => {
    expect(problemWith(doc(trip({ draft: true, steps: [{ ...step, speed: 0 }] })), ID)).toMatch(/bad speed/)
  })
  it('reads a file from before drafts as finished, and writes it back unchanged', () => {
    const old = `${JSON.stringify(doc(trip()), null, 2)}\n`
    const read = JSON.parse(old) as StudioDoc
    expect(problemWith(read, ID)).toBeNull()
    expect(serialise(read)).toBe(old)
  })
  it('keeps the mark through cleaning, and drops it once finished', () => {
    expect(cleanDoc(doc(trip({ draft: true }))).journeys[0].draft).toBe(true)
    expect(serialise(doc(trip({ draft: undefined })))).not.toContain('draft')
  })
  it('says what is missing before it can be finished', () => {
    expect(journeyNeeds(trip({ steps: [] }))).toMatch(/step/)
    expect(journeyNeeds(trip({ title: UNTITLED }))).toMatch(/title/)
    expect(journeyNeeds(trip())).toBeNull()
  })
})
