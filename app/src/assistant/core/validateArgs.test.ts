import { describe, it, expect } from 'vitest'
import { normalizeArgs, validateArgs, type ToolDef } from './validateArgs'
import { tools } from './testKit'

const def = (n: string) => tools.find((t) => t.function.name === n)!

describe('validateArgs against the generated tool schemas', () => {
  it('accepts a good query_data request', () => {
    expect(validateArgs(def('query_data'), { view: 'qv_stints', aggregate: { fn: 'count', col: 'stint' }, limit: 5 })).toBeNull()
  })
  it('rejects an unknown view and lists the allowed ones', () => {
    const e = validateArgs(def('query_data'), { view: 'runLabQuery' })
    expect(e?.reason).toMatch(/view/)
    expect(e?.allowed).toContain('qv_laps')
  })
  it('rejects a limit above 25, too many scopes, a missing required key and a wrong type', () => {
    expect(validateArgs(def('query_data'), { view: 'qv_laps', limit: 26 })?.reason).toMatch(/at most 25/)
    expect(validateArgs(def('get_fact_cards'), { scopes: [{}, {}, {}, {}], bundle: 'teammate_race' })?.reason).toMatch(/more than 3/)
    expect(validateArgs(def('navigate'), {})?.reason).toMatch(/route is required/)
    expect(validateArgs(def('list_values'), { domain: 'driver', limit: 'ten' })?.reason).toMatch(/integer/)
  })
  it('refuses any top-level key no schema names', () => {
    const e = validateArgs(def('query_data'), { view: 'qv_laps', sql: 'select 1' })
    expect(e?.reason).toMatch(/not an argument/)
    expect(validateArgs(def('make_chart'), { result_id: 'x', code: '<script>' })?.reason).toMatch(/not an argument/)
  })
  it('rejects non-object and unparsable arguments', () => {
    expect(validateArgs(def('navigate'), 'route')?.reason).toMatch(/object/)
    expect(validateArgs(def('navigate'), { __unparsable: true })?.reason).toMatch(/JSON/)
  })
})

describe('normalizeArgs (one-reading slips from a small model)', () => {
  const fc: ToolDef = { type: 'function', function: { name: 'get_fact_cards', parameters: { type: 'object', properties: {
    scopes: { type: 'array', items: { type: 'object' } },
    kinds: { type: 'array', items: { type: 'string', enum: ['race.winner', 'race.fastest_lap', 'race.result', 'season.result'] } },
    bundle: { type: 'string', enum: ['race_facts', 'teammate_race'] },
  } } } }
  const lv: ToolDef = { type: 'function', function: { name: 'list_values', parameters: { type: 'object', required: ['domain'], properties: {
    domain: { type: 'string', enum: ['race', 'columns'] }, query: { type: 'string' }, view: { type: 'string', enum: ['qv_laps'] },
  } } } }
  it('maps an unprefixed kind to the single allowed kind it ends', () => {
    const a = normalizeArgs(fc, { kinds: ['winner', 'fastest_lap'], scopes: [{ race_id: '2023_20' }] })
    expect(a).toEqual({ kinds: ['race.winner', 'race.fastest_lap'], scopes: [{ race_id: '2023_20' }] })
    expect(validateArgs(fc, a)).toBeNull()
  })
  it('does not guess when an unprefixed kind is ambiguous', () => {
    const a = normalizeArgs(fc, { kinds: ['result'] }) // race.result or season.result
    expect(a).toEqual({ kinds: ['result'] })
    expect(validateArgs(fc, a)?.reason).toMatch(/not an allowed value/)
  })
  it('drops unknown kinds when a valid bundle carries the recipe', () => {
    expect(normalizeArgs(fc, { bundle: 'race_facts', kinds: ['nonsense'], scopes: [] })).toEqual({ bundle: 'race_facts', scopes: [] })
    expect(normalizeArgs(fc, { bundle: 'race_facts', kinds: [] })).toEqual({ bundle: 'race_facts' })
  })
  it('keeps unknown kinds (so validation reports them) when the bundle is not valid', () => {
    expect(normalizeArgs(fc, { bundle: 'race.result', kinds: ['nonsense'] })).toEqual({ bundle: 'race.result', kinds: ['nonsense'] })
  })
  it('drops view on a non-columns lookup, keeps it for columns', () => {
    expect(normalizeArgs(lv, { domain: 'race', query: 'Sao Paulo', view: 'full' })).toEqual({ domain: 'race', query: 'Sao Paulo' })
    expect(normalizeArgs(lv, { domain: 'columns', view: 'qv_laps' })).toEqual({ domain: 'columns', view: 'qv_laps' })
  })
  it('does not mutate its input', () => {
    const input = { domain: 'race', view: 'x' }
    normalizeArgs(lv, input)
    expect(input).toEqual({ domain: 'race', view: 'x' })
  })
})

describe('normalizeArgs: null is an argument left out', () => {
  it('drops optional nulls (season: null on a driver lookup) and null scope keys, and keeps required ones', () => {
    const lv = def('list_values')
    const out = normalizeArgs(lv, { domain: 'driver', query: 'Verstappen', season: null })
    expect(out).toEqual({ domain: 'driver', query: 'Verstappen' })
    expect(validateArgs(lv, out)).toBeNull()
    expect(normalizeArgs(lv, { domain: null })).toEqual({ domain: null })
    expect(validateArgs(lv, normalizeArgs(lv, { domain: null }))).not.toBeNull()
    expect(normalizeArgs(def('get_fact_cards'), { bundle: 'stint_describe', scopes: [{ race_id: '2024_1', driver_id: 'VER', season: null }] })).toMatchObject({ scopes: [{ race_id: '2024_1', driver_id: 'VER' }] })
  })
})

describe('normalizeArgs: a bundle scope split over several objects', () => {
  const fc = () => def('get_fact_cards')
  it('is joined when no key has two values', () => {
    expect(normalizeArgs(fc(), { bundle: 'stint_describe', scopes: [{ race_id: '2024_1' }, { driver_id: 'VER' }] })).toMatchObject({ scopes: [{ race_id: '2024_1', driver_id: 'VER' }] })
  })
  it('is left alone for two drivers, or without a bundle', () => {
    const two = [{ race_id: '2024_1', driver_id: 'VER' }, { race_id: '2024_1', driver_id: 'PER' }]
    expect(normalizeArgs(fc(), { bundle: 'stint_describe', scopes: two })).toMatchObject({ scopes: two })
    const split = [{ race_id: '2024_1' }, { driver_id: 'VER' }]
    expect(normalizeArgs(fc(), { kinds: ['race.result'], scopes: split })).toMatchObject({ scopes: split })
  })
})
