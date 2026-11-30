// A model's typographic hyphens, spaces and apostrophes read as the plain ones: wording that is there counts, and a
// forbidden claim written with them is still caught. The rules and their patterns are unchanged.
import { describe, it, expect } from 'vitest'
import { checkAnswer, plainTypography, type FactCard } from './checker'

const held: FactCard = { id: 'pit_strategy.verdict:2024_1:VER:1', metric: 'strategy_verdict', status: 'held', value: null }
const verdict = (answer: string, code: string) => checkAnswer({ answer, cards: [held] }).results.find((r) => r.code === code)!

describe('checker: typographic characters', () => {
  it('internal wording written with non-breaking hyphens is still caught on a held card', () => {
    const answer = 'The pit‑call detail is not yet published: pit‑call checks are being re‑measured.'
    expect(verdict(answer, 'HELD_CARD_WORDING').forbidden_hits.map((h) => h.text)).toEqual(['re-measur'])
  })
  it('a plain held sentence with a non-breaking hyphen passes', () => {
    expect(verdict('The pit‑call detail is not yet published.', 'HELD_CARD_WORDING').verdict).toBe('pass')
  })
  it('a forbidden claim written with a no-break space is still caught', () => {
    const r = verdict('He should have pitted earlier.', 'PIT_CALL_REPRODUCTION_RATE')
    expect(r.forbidden_hits.map((h) => h.text)).toEqual(['should have pitted'])
  })
  it('changes only hyphens, narrow and no-break spaces and the curly apostrophe', () => {
    expect(plainTypography('a‐b‑c d e f’g – —')).toBe("a-b-c d e f'g – —")
  })
})
