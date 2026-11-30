// The two real failures as graded runs: a wrong driver name (grounded numbers, wrong person) and the lap time split.
import { describe, it, expect } from 'vitest'
import entities from '../entities/__fixtures__/assistant_entities.json'
import { demoCards } from '../core/testKit'
import type { Card } from '../cards/card.types'
import type { EntityRow } from '../listValues'
import { createCardTable, grade, type RunObservation } from './grade'
import { QUESTIONS } from './questions'

const base = demoCards.find((c) => c.kind === 'race.result')!
const fastest = {
  ...base,
  id: 'race.fastest_lap:2024_1',
  kind: 'race.fastest_lap',
  metric: 'fastest_valid_lap_time_s',
  unit: 's',
  value: 92.608,
  display: 'VER, 1:32.608 on lap 39 (fastest valid timed lap; deleted laps are not counted)',
  scope: { ...base.scope, season: 2024, race_id: '2024_1', driver_id: 'VER', constructor_id: 'Red Bull Racing', lap: 39 },
} as Card
const table = createCardTable([fastest])
const q = QUESTIONS.find((x) => x.id === 'fl-who-2024_1')!
const run = (answer: string): RunObservation => ({
  question_id: q.id, repeat: 1, mode: 'test', status: 'answered', answer, tools: [{ name: 'get_fact_cards', arguments: { bundle: 'race_facts' }, status: 'ok' }],
  cards_received: [fastest.id], results: [], query_results: [], budget: { total: 4900, peak_context: 2600, rounds: 2, neurons: 92, estimated: true },
  rounds: 2, repaired: false, repair_skipped: false, first_draft_failed: [], loop_notes: [], usage_rounds: [],
})
const ents = entities as unknown as EntityRow[]

describe('eval: fl-who-2024_1 (Who drove the fastest lap at Bahrain 2024?)', () => {
  it('a correct answer, lap time written 1 : 32.608, passes grounding and the quote check', () => {
    const g = grade(q, run('Max Verstappen (VER) drove it: 1 : 32.608 on lap 39 [card race.fastest_lap:2024_1].'), table, ents)
    expect(g.checks.grounded.pass).toBe(true)
    expect(g.checks.expected_value.pass).toBe(true)
  })
  it('Lewis Hamilton fails grounding with the name note, though every number matches', () => {
    const g = grade(q, run('The fastest lap at Bahrain 2024 was set by Lewis Hamilton, 1:32.608 on lap 39 [card race.fastest_lap:2024_1].'), table, ents)
    expect(g.checks.grounded.pass).toBe(false)
    expect(JSON.stringify(g.checks.grounded)).toContain('Names Lewis Hamilton, but the card says VER')
  })
  it('without entities the grader behaves as before (the wrong name passes: the gap this fixes)', () => {
    const g = grade(q, run('The fastest lap at Bahrain 2024 was set by Lewis Hamilton, 1:32.608 on lap 39 [card race.fastest_lap:2024_1].'), table)
    expect(g.checks.grounded.pass).toBe(true)
  })
})

describe('eval: rw-lookup-2023_20 is a lookup first, then the card', () => {
  it('expects list_values before get_fact_cards', () => {
    const r = QUESTIONS.find((x) => x.id === 'rw-lookup-2023_20')!
    expect(r.expected_tools).toEqual(['list_values', 'get_fact_cards'])
  })
})
