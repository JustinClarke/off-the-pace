// The home page's static example answer must match the published cards it quotes. Reads
// <AX04_DATA_DIR>/assistant/cards/2023.parquet (a dir laid out like app/public/data, e.g. app/public/data itself)
// through duckdb-wasm's Node bundle, the same engine the other data tests use. Skips when the env var is unset.
// The internal-consistency block always runs.
// @vitest-environment node
import { describe, it, expect } from 'vitest'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { createWasmEngine } from '../../assistant/cards/headless/adapter'
import { EXAMPLE_ANSWER, EXAMPLE_FACTS, EXAMPLE_SOURCES, EXAMPLE_QUESTION } from './exampleAnswer'

const DATA = process.env.AX04_DATA_DIR ?? ''
const PARQUET = join(DATA, 'assistant', 'cards', '2023.parquet')
const enabled = DATA !== '' && existsSync(PARQUET)
if (!enabled) console.warn('[home exampleAnswer] parquet check skipped: set AX04_DATA_DIR to a dir containing assistant/cards/2023.parquet')

describe('example answer is internally consistent', () => {
  const text = EXAMPLE_ANSWER.map((p) => p.text).join('')
  it('chips appear verbatim in the sentence and point at known sources', () => {
    for (const p of EXAMPLE_ANSWER) if (p.kind === 'chip') expect(EXAMPLE_SOURCES[p.source]).toBeDefined()
    expect(text).toContain('59 comparable clean laps')
    expect(text).toContain('0.62 seconds per lap')
    expect(text).not.toMatch(/tyre adjust/i)
    expect(EXAMPLE_QUESTION).toContain('Verstappen')
  })
  it('displayed numbers derive from the card facts', () => {
    expect(Math.abs(EXAMPLE_FACTS.gap.value).toFixed(2)).toBe('0.62')
    expect(EXAMPLE_FACTS.gap.n).toBe(59)
    expect(EXAMPLE_SOURCES.gap.display).toContain('-0.617')
  })
})

type Row = Record<string, unknown>

describe.skipIf(!enabled)('example answer matches the published 2023 cards', () => {
  it('teammate gap and race result agree with the parquet', async () => {
    const engine = await createWasmEngine()
    engine.registerFile('cards.parquet', PARQUET)
    const rows = (await engine.run(
      'select id, label, value, display, n_count, interval_low, interval_high, policy_fields, status from \'cards.parquet\' where id in (?, ?)',
      [EXAMPLE_SOURCES.gap.id, EXAMPLE_SOURCES.result.id],
    )) as Row[]
    engine.close()
    const byId = new Map(rows.map((r) => [String(r.id), r]))
    const gap = byId.get(EXAMPLE_SOURCES.gap.id)!
    const res = byId.get(EXAMPLE_SOURCES.result.id)!
    expect(gap).toBeDefined()
    expect(res).toBeDefined()

    expect(gap.label).toBe(EXAMPLE_SOURCES.gap.cardLabel)
    expect(Math.abs(Number(gap.value)).toFixed(2)).toBe('0.62')
    expect(Number(gap.n_count)).toBe(59)
    expect(String(gap.display)).toContain('vs PER')
    expect(JSON.parse(String(gap.policy_fields)).teammate_id).toBe('PER')
    expect(Number(gap.interval_low)).toBeCloseTo(EXAMPLE_FACTS.gap.intervalLow, 3)
    expect(Number(gap.interval_high)).toBeCloseTo(EXAMPLE_FACTS.gap.intervalHigh, 3)

    expect(res.label).toBe(EXAMPLE_SOURCES.result.cardLabel)
    expect(Number(res.value)).toBe(1)
    expect(String(res.display)).toMatch(/^P1 from grid P1/)
  }, 60_000)
})
