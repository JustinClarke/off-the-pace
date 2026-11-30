// The held sentences reach the model and fans, so they carry no code, ticket or figure, name what they wait on in the
// words HELD_CARD_WORDING accepts, and fit the model projection. A published reason never passes through.
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { HELD_SENTENCE, PIT_SENTENCE, plainHeldReason } from './heldReason'
import { heldReasonFor, registry } from './registry'
import { policy } from '../honesty/checker'
import { createCardStore } from '../core/cardStore'
import { toModelProjection } from './project'
import { findUngroundedNumbers } from '../grounding'
import { demoCards } from '../core/testKit'
import { playbook } from '../prompt/bundles'

const rule = (code: string) => policy.rules.find((r) => r.code === code)!
const meets = (code: string, text: string) => rule(code).required_wording.all_of.every((group) => group.some((p) => new RegExp(p, 'iu').test(text)))
const forbidden = (code: string, text: string) => rule(code).forbidden_claim.patterns.filter((p) => new RegExp(p, 'iu').test(text))
const DEVELOPER = /[A-Z]{2,}_[A-Z_]+|\b[A-Z]{2}-\d+|\bheld until\b|\d/

describe('plain held reasons', () => {
  const kinds = [...registry.filter((s) => heldReasonFor(s)).map((s) => s.kind), ...Object.keys(playbook.pending_kinds)]

  it.each(kinds)('%s: no code, ticket, figure or internal work; says it is not available', (kind) => {
    const s = plainHeldReason(kind, 'PIT_CALL_REPRODUCTION_RATE, held until AX-18: Carry the measured rate (33.9% within +/-2 laps).')
    expect(s).not.toMatch(/wake|calibrat|re-?measur|redo|waits? on/i)
    expect(s).not.toMatch(DEVELOPER)
    expect(s.length).toBeLessThanOrEqual(64)
    expect(meets('HELD_CARD_WORDING', s), s).toBe(true)
    expect(forbidden('HELD_CARD_WORDING', s)).toEqual([])
    expect(plainHeldReason(kind, s)).toBe(s)
  })

  it('the pit sentence is the one system.md asks for, and satisfies the pit rule', () => {
    expect(readFileSync(join(import.meta.dirname, '../prompt/system.md'), 'utf8')).toContain(`"${PIT_SENTENCE}"`)
    expect(meets('PIT_CALL_REPRODUCTION_RATE', PIT_SENTENCE)).toBe(true)
    expect(forbidden('PIT_CALL_REPRODUCTION_RATE', PIT_SENTENCE)).toEqual([])
  })

  it('the card store hands out the plain sentence, so a held reason backs no number and the model never sees it', () => {
    const raw = demoCards.find((c) => c.id === 'pit_strategy.verdict:2024_1:VER:1')!
    expect(raw.held_reason).toMatch(/AX-18/)
    const card = createCardStore(demoCards).byId(raw.id)!
    expect(card.held_reason).toBe(HELD_SENTENCE.pit)
    expect(JSON.stringify(toModelProjection(raw))).not.toMatch(/AX-18|33\.9/)
    // Even the raw card (never handed out by the store) grounds nothing with its reason's figures.
    expect(findUngroundedNumbers('It was 33.9 % within 2 laps.', { cards: [raw] }).map((u) => u.text)).toEqual(['33.9', '2'])
  })
})
