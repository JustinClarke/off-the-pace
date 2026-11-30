import { describe, it, expect, vi, beforeEach } from 'vitest'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { createDispatcher, TOOL_NAMES } from './dispatcher'
import { demoCards, okQuery, testDeps, tools } from './testKit'
import { clearResults } from '../queryBuilder/store'
import { clearCharts, getChart } from '../charts/chartStore'
import type { ToolCall } from './types'
import { listValuesFromRows, type EntityRow } from '../listValues'
import entities from '../entities/__fixtures__/assistant_entities.json'
import { createCardStore } from './cardStore'
import type { Card } from '../cards/card.types'

const entityRows = entities as unknown as EntityRow[]

const call = (name: string, args: unknown): ToolCall => ({ id: 'c1', name, arguments: args })

beforeEach(() => {
  clearResults()
  clearCharts()
})

describe('dispatcher: the seven tools and refusals', () => {
  it('registers exactly the seven tools of AD2, in the generated schemas', () => {
    expect([...TOOL_NAMES].sort()).toEqual(tools.map((t) => t.function.name).sort())
    expect(TOOL_NAMES).toHaveLength(7)
  })

  it('an unknown tool is a structured error, not a throw', async () => {
    const d = createDispatcher(testDeps())
    const r = await d.dispatch(call('run_sql', { sql: 'select 1' }))
    expect(r).toMatchObject({ status: 'error', reason: 'unknown tool' })
    expect(r.allowed).toEqual([...TOOL_NAMES])
  })

  it('schema rejection of an unknown view never reaches the builder', async () => {
    const queryData = vi.fn()
    const d = createDispatcher(testDeps({ queryData }))
    const r = await d.dispatch(call('query_data', { view: 'laps_raw', aggregate: { fn: 'count', col: 'lap' } }))
    expect(r.status).toBe('error')
    expect(r.reason).toMatch(/view/)
    expect(r.allowed).toContain('qv_laps')
    expect(queryData).not.toHaveBeenCalled()
  })

  it('bad arguments (not JSON, wrong type, extra key) are errors', async () => {
    const d = createDispatcher(testDeps())
    expect((await d.dispatch(call('navigate', { __unparsable: true }))).status).toBe('error')
    expect((await d.dispatch(call('list_values', { domain: 'driver', limit: 99 }))).status).toBe('error')
    expect((await d.dispatch(call('list_values', { domain: 'driver', sql: 'x' }))).reason).toMatch(/not an argument/)
  })

  it('a thrown tool failure becomes a tool error', async () => {
    const d = createDispatcher(
      testDeps({
        listValues: async () => {
          throw new Error('boom')
        },
      }),
    )
    const r = await d.dispatch(call('list_values', { domain: 'driver', query: 'x' }))
    expect(r).toMatchObject({ status: 'error' })
    expect(r.reason).toMatch(/tool_failed/)
  })
})

describe('row-cap argument is in no tool schema (AX-11 re-check)', () => {
  it('no generated schema, and no template, names a row cap', () => {
    const rx = /row_?cap|rowcap|max_?rows|COMPARE_ROW_CAP/i
    expect(JSON.stringify(tools)).not.toMatch(rx)
    const tpl = readFileSync(join(__dirname, '../prompt/tools.template.json'), 'utf8')
    expect(tpl).not.toMatch(rx)
    const q = tools.find((t) => t.function.name === 'query_data')!
    expect((q.function.parameters.properties as Record<string, { maximum?: number }>).limit.maximum).toBe(25)
    const cmp = tools.find((t) => t.function.name === 'compare_lap_times')!
    expect(Object.keys(cmp.function.parameters.properties!).sort()).toEqual(['driver_a', 'driver_b', 'race_id'])
  })

  it('a model that sends rowCap (any spelling) to any tool is refused before the tool runs', async () => {
    const queryData = vi.fn()
    const compareLapTimes = vi.fn()
    const d = createDispatcher(testDeps({ queryData, compareLapTimes }))
    for (const key of ['rowCap', 'row_cap', 'rowcap']) {
      const q = await d.dispatch(call('query_data', { view: 'qv_stints', aggregate: { fn: 'count', col: 'stint' }, [key]: 500 }))
      expect(q.status).toBe('error')
      const c = await d.dispatch(call('compare_lap_times', { race_id: '2024_8', driver_a: 'LEC', driver_b: 'VER', [key]: 500 }))
      expect(c.status).toBe('error')
    }
    expect(queryData).not.toHaveBeenCalled()
    expect(compareLapTimes).not.toHaveBeenCalled()
  })
})

describe('get_fact_cards', () => {
  it('bundle teammate_race for a (driver, race) returns the whole recipe in ONE dispatch (store stubbed)', async () => {
    const d = createDispatcher(testDeps())
    const r = await d.dispatch(call('get_fact_cards', { bundle: 'teammate_race', scopes: [{ race_id: '2024_1', driver_id: 'VER' }] }))
    expect(r.status).toBe('ok')
    const ids = (r.cards as { id: string }[]).map((c) => c.id)
    // teammate PER was found by the store (display "vs PER"), not by the model
    expect(ids).toEqual(
      expect.arrayContaining([
        'race.teammate_gap:2024_1:VER',
        'race.teammate_gap:2024_1:PER',
        'race.result:2024_1:VER',
        'race.result:2024_1:PER',
        'race.cautions:2024_1',
        'driver_race.pit_stops:2024_1:VER',
      ]),
    )
    expect(ids.length).toBeLessThanOrEqual(10)
    expect(d.session.cards.size).toBe(ids.length)
    // projections, not full cards
    expect((r.cards as object[])[0]).toHaveProperty('lbl')
    expect((r.cards as object[])[0]).not.toHaveProperty('source')
  })

  it('includes a held stub of the recipe link when the store has one', async () => {
    const d = createDispatcher(testDeps())
    const r = await d.dispatch(call('get_fact_cards', { bundle: 'teammate_race', scopes: [{ race_id: '2024_1', driver_id: 'VER' }] }))
    const stub = (r.cards as { id: string; v: unknown }[]).find((c) => c.id.startsWith('race_driver.skill_components:2024_1:VER'))
    expect(stub, 'held link has a stub card').toBeDefined()
    expect(stub!.v).toBeNull()
  })

  it('a bundle with the scope missing is a structured error naming what is missing', async () => {
    const d = createDispatcher(testDeps())
    const r = await d.dispatch(call('get_fact_cards', { bundle: 'teammate_race', scopes: [{ season: 2024 }] }))
    expect(r).toMatchObject({ status: 'error', reason: 'scope_incomplete' })
  })

  it('a bundle without a recipe is refused (schema enum)', async () => {
    const d = createDispatcher(testDeps())
    const r = await d.dispatch(call('get_fact_cards', { bundle: 'what_if', scopes: [{ race_id: '2024_1' }] }))
    expect(r.status).toBe('error')
  })

  it('kinds + scopes find cards; at most 10 are returned and cards_dropped says how many were left', async () => {
    const d = createDispatcher(testDeps())
    const r = await d.dispatch(call('get_fact_cards', { kinds: ['race.result'], scopes: [{ season: 2024 }, { season: 2020 }, { season: 2018 }] }))
    expect(r.status).toBe('ok')
    expect((r.cards as unknown[]).length).toBeLessThanOrEqual(10)
    expect((r.cards as unknown[]).length).toBeGreaterThan(0)
  })

  it('kinds without a scope, and neither kinds nor bundle, are errors', async () => {
    const d = createDispatcher(testDeps())
    expect((await d.dispatch(call('get_fact_cards', { kinds: ['race.result'] }))).reason).toMatch(/scopes_required/)
    expect((await d.dispatch(call('get_fact_cards', {}))).reason).toMatch(/give kinds/)
  })

  it('a held kind with no stub is a structured error carrying its reason (refused call: held card)', async () => {
    const d = createDispatcher(testDeps({ kinds: [{ kind: 'pit_strategy.verdict', held_reason: 'held until the reproduction rate is re-measured' }] }))
    const r = await d.dispatch(call('get_fact_cards', { kinds: ['pit_strategy.verdict'], scopes: [{ race_id: '2023_6', driver_id: 'VER' }] }))
    expect(r).toMatchObject({ status: 'error', reason: 'held' })
    expect(r.held).toEqual([{ kind: 'pit_strategy.verdict', held_reason: 'Pit-call results are not available yet.' }])
  })

  it('no card for a live kind is no_data (ids the data knows, nothing built for them)', async () => {
    const d = createDispatcher(testDeps({ listValues: async (i) => listValuesFromRows(entityRows, i) }))
    const r = await d.dispatch(call('get_fact_cards', { kinds: ['race.result'], scopes: [{ race_id: '2023_20', driver_id: 'VER' }] }))
    expect(r).toMatchObject({ status: 'no_data' })
  })

  it('the demo store has what these tests rely on', () => {
    expect(demoCards.some((c) => c.id === 'race.teammate_gap:2024_1:VER')).toBe(true)
  })
})

describe('list_values cache', () => {
  it('a repeated lookup makes no second call and is flagged cached', async () => {
    const listValues = vi.fn(async () => ({ status: 'ok' as const, rows: [{ code: 'PER', display: 'Sergio Perez', aliases_matched: ['checo'], seasons: '2018-2024' }] }))
    const d = createDispatcher(testDeps({ listValues }))
    const a = await d.dispatch(call('list_values', { domain: 'driver', query: 'Checo' }))
    const b = await d.dispatch(call('list_values', { domain: 'driver', query: ' checo ' }))
    expect(listValues).toHaveBeenCalledTimes(1)
    expect(a.cached).toBeUndefined()
    expect(b.cached).toBe(true)
    expect(d.session.listValuesCacheHits).toBe(1)
    expect(d.session.listValuesLookups).toBe(1)
    await d.dispatch(call('list_values', { domain: 'driver', query: 'Seb' }))
    expect(listValues).toHaveBeenCalledTimes(2)
  })
})

describe('query_data', () => {
  it('passes a bounded request to the builder and records the result for grounding and charts', async () => {
    const queryData = vi.fn(async () => okQuery())
    const d = createDispatcher(testDeps({ queryData }))
    const r = await d.dispatch(call('query_data', { view: 'qv_stints', group_by: ['driver_id'], aggregate: { fn: 'count', col: 'stint' }, limit: 10 }))
    expect(r).toMatchObject({ status: 'ok', label: 'computed_not_card', result_id: 'q0000000001' })
    expect(d.session.queryResults).toHaveLength(1)
  })

  it('maps no_data and builder errors to tool results', async () => {
    const d1 = createDispatcher(testDeps({ queryData: async () => ({ status: 'no_data', view: 'qv_stints', reason: 'no rows match the filters' }) }))
    expect(await d1.dispatch(call('query_data', { view: 'qv_stints' }))).toMatchObject({ status: 'no_data', reason: 'no rows match the filters' })
    const d2 = createDispatcher(testDeps({ queryData: async () => ({ status: 'error', code: 'unknown_column', field: 'x', message: 'no such column', allowed: { columns: ['a'] } }) }))
    expect(await d2.dispatch(call('query_data', { view: 'qv_stints' }))).toMatchObject({ status: 'error', reason: 'unknown_column: no such column', allowed: { columns: ['a'] } })
  })
})

describe('make_chart and compare_lap_times', () => {
  it('make_chart builds the spec from a stored result; the model never writes one', async () => {
    const d = createDispatcher(testDeps())
    await d.dispatch(call('query_data', { view: 'qv_stints', group_by: ['driver_id'], aggregate: { fn: 'count', col: 'stint' } }))
    const r = await d.dispatch(call('make_chart', { result_id: 'q0000000001' }))
    expect(r).toMatchObject({ status: 'ok', series_count: 1, n: 2 })
    expect(Object.keys(r).sort()).toEqual(['chart_id', 'n', 'series_count', 'status'])
    expect(getChart(r.chart_id as string)?.spec.type).toBe('bar')
    expect(d.session.chartIds).toEqual([r.chart_id])
  })

  it('make_chart refuses a result_id from no query this session, and a result with no group_by', async () => {
    const d = createDispatcher(testDeps())
    expect(await d.dispatch(call('make_chart', { result_id: 'deadbeef0000' }))).toMatchObject({ status: 'error' })
    const flat = { ...okQuery('q0000000002'), group_by: [] as string[] }
    const d2 = createDispatcher(testDeps({ queryData: async () => flat }))
    await d2.dispatch(call('query_data', { view: 'qv_stints' }))
    expect((await d2.dispatch(call('make_chart', { result_id: 'q0000000002' }))).reason).toMatch(/group_by/)
  })

  it('compare_lap_times calls the AX-11 function and records the chart; absent -> not_available_yet', async () => {
    const compareLapTimes = vi.fn(async () => ({ status: 'ok' as const, chart_id: 'chart_9', n_a: 76, n_b: 74, laps_missing: 2 }))
    const d = createDispatcher(testDeps({ compareLapTimes }))
    const r = await d.dispatch(call('compare_lap_times', { race_id: '2024_8', driver_a: 'LEC', driver_b: 'VER' }))
    expect(r).toMatchObject({ status: 'ok', chart_id: 'chart_9' })
    expect(compareLapTimes).toHaveBeenCalledWith('LEC', 'VER', '2024_8')
    const d2 = createDispatcher(testDeps())
    expect(await d2.dispatch(call('compare_lap_times', { race_id: '2024_8', driver_a: 'LEC', driver_b: 'VER' }))).toMatchObject({ status: 'error', reason: 'not_available_yet' })
  })
})

describe('navigate and explain_page', () => {
  it('navigate returns a validated URL and records it; a bad route is an error', async () => {
    const d = createDispatcher(testDeps())
    const ok = await d.dispatch(call('navigate', { route: '/ml/simulator' }))
    expect(ok.status).toBe('ok')
    expect(String(ok.url)).toContain('/ml/simulator')
    expect(d.session.links).toHaveLength(1)
    const bad = await d.dispatch(call('navigate', { route: 'https://evil.example/x' }))
    expect(bad.status).toBe('error')
  })

  it('explain_page returns a summary for a known page and an error listing known pages otherwise', async () => {
    const d = createDispatcher(testDeps())
    const ok = await d.dispatch(call('explain_page', { page: '/drivers/ratings-timeline' }))
    expect(ok).toMatchObject({ status: 'ok', page_id: 'era-ratings-timeline' })
    expect(String(ok.summary).length).toBeGreaterThan(50)
    const bad = await d.dispatch(call('explain_page', { page: 'nope' }))
    expect(bad.status).toBe('error')
    expect(Array.isArray(bad.allowed)).toBe(true)
  })
})

describe('code path: no module under core/ runs raw SQL', () => {
  const files = readdirSync(__dirname).filter((f) => f.endsWith('.ts') && !f.endsWith('.test.ts') && f !== 'testKit.ts')
  it('has source files to scan', () => {
    expect(files.length).toBeGreaterThanOrEqual(8)
  })
  for (const f of files) {
    const src = readFileSync(join(__dirname, f), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')
    it(`${f} does not import runLabQuery or the lab layer, and builds no SQL from model text`, () => {
      expect(src).not.toMatch(/runLabQuery|queryLab|assertReadOnly|registerPartitionedParquet|rawQuery/)
      expect(src).not.toMatch(/\b(SELECT|INSERT|UPDATE|DELETE|DROP|CREATE)\b[^'"`\n]*(\$\{|\+\s*\w)/)
      expect(src).not.toMatch(/\bnew Function\(|\beval\(/)
    })
  }
})


describe('get_fact_cards: ids given as names', () => {
  const winnerOf = (race: string, driver: string): Card => {
    const base = demoCards.find((c) => c.kind === 'race.result')!
    return { ...base, id: `race.winner:${race}`, kind: 'race.winner', metric: 'race_winner', value: driver, unit: null, display: null, scope: { ...base.scope, season: Number(race.slice(0, 4)), race_id: race, driver_id: driver } } as Card
  }
  const sp = winnerOf('2023_20', 'VER')
  const deps = (listValues = vi.fn(async (i) => listValuesFromRows(entityRows, i))) =>
    testDeps({ cards: createCardStore([...demoCards, sp]), listValues })

  it.each(['2023_Sao_Paulo', '2023 São Paulo', 'sao_paulo_2023', '2023 Sao Paulo Grand Prix', 'São Paulo GP 2023'])('resolves race_id %s to 2023_20 and says so', async (name) => {
    const d = createDispatcher(deps())
    const r = await d.dispatch(call('get_fact_cards', { kinds: ['race.winner'], scopes: [{ race_id: name }] }))
    expect(r.status).toBe('ok')
    expect((r.cards as { id: string; v: string }[]).map((c) => [c.id, c.v])).toEqual([['race.winner:2023_20', 'VER']])
    expect(r.resolved).toEqual({ [`race_id ${name}`]: expect.stringContaining('2023_20') })
    expect(String(r.note)).toContain('2023_20')
    expect(d.session.cards.has('race.winner:2023_20')).toBe(true)
  })

  it('a name with no year is refused, not guessed: the model must pick a season', async () => {
    const d = createDispatcher(deps())
    const r = await d.dispatch(call('get_fact_cards', { kinds: ['race.winner'], scopes: [{ race_id: 'Sao Paulo' }] }))
    expect(r).toMatchObject({ status: 'error', reason: 'unknown race_id', value: 'Sao Paulo' })
    expect(r.hint).toContain("list_values domain race, e.g. {domain:'race', query:'Sao Paulo'")
    expect((r.candidates as string[]).length).toBeGreaterThan(1)
    expect((r.candidates as string[]).length).toBeLessThanOrEqual(3)
  })

  it('an unmatched or ambiguous name is the unknown race_id error with the exact hint and up to 3 candidates', async () => {
    const d = createDispatcher(deps())
    const none = await d.dispatch(call('get_fact_cards', { kinds: ['race.winner'], scopes: [{ race_id: '2023_Atlantis' }] }))
    expect(none).toMatchObject({ status: 'error', reason: 'unknown race_id', hint: "look it up with list_values domain race, e.g. {domain:'race', query:'Atlantis', season:2023}", candidates: [] })
    const many = await d.dispatch(call('get_fact_cards', { kinds: ['race.winner'], scopes: [{ race_id: '2023 United States' }] }))
    expect(many).toMatchObject({ status: 'error', reason: 'unknown race_id' })
    expect((many.candidates as string[]).length).toBeLessThanOrEqual(3)
  })

  it('a well-formed id the data does not know (2023_99) is the same error, not a silent no_data', async () => {
    const d = createDispatcher(deps())
    const r = await d.dispatch(call('get_fact_cards', { kinds: ['race.winner'], scopes: [{ race_id: '2023_99' }] }))
    expect(r).toMatchObject({ status: 'error', reason: 'unknown race_id', value: '2023_99' })
  })

  it('a known id is looked up only when the result is empty (no extra list_values on the happy path)', async () => {
    const lv = vi.fn(async (i) => listValuesFromRows(entityRows, i))
    const d = createDispatcher(deps(lv))
    await d.dispatch(call('get_fact_cards', { kinds: ['race.winner'], scopes: [{ race_id: '2023_20' }] }))
    expect(lv).not.toHaveBeenCalled()
  })

  it('driver_id given as a name or in lower case resolves to the code', async () => {
    const d = createDispatcher(deps())
    for (const name of ['Verstappen', 'Max Verstappen', 'ver']) {
      const r = await d.dispatch(call('get_fact_cards', { kinds: ['race.result'], scopes: [{ race_id: '2024_1', driver_id: name }] }))
      expect(r.status, name).toBe('ok')
      expect((r.cards as { id: string }[])[0].id).toBe('race.result:2024_1:VER')
      expect(r.resolved).toEqual({ [`driver_id ${name}`]: expect.stringContaining('VER') })
    }
  })

  it('an unknown driver is refused with a driver lookup hint', async () => {
    const d = createDispatcher(deps())
    const r = await d.dispatch(call('get_fact_cards', { kinds: ['race.result'], scopes: [{ race_id: '2024_1', driver_id: 'XXX' }] }))
    expect(r).toMatchObject({ status: 'error', reason: 'unknown driver_id' })
    expect(r.hint).toContain("list_values domain driver, e.g. {domain:'driver'")
  })

  it('resolution also covers the bundle path', async () => {
    const d = createDispatcher(deps())
    const r = await d.dispatch(call('get_fact_cards', { bundle: 'teammate_race', scopes: [{ race_id: '2024_1', driver_id: 'Verstappen' }] }))
    expect(r.status).toBe('ok')
    expect(r.resolved).toBeDefined()
  })
})

describe('held pit-call cards and the 10-card cap', () => {
  const VERDICT = 'pit_strategy.verdict'
  const ids = (r: Record<string, unknown>) => ((r.cards as { id: string }[] | undefined) ?? []).map((c) => c.id)

  it('a race-only request for a held verdict returns no driver’s cards, only the plain reason and how to ask', async () => {
    const d = createDispatcher(testDeps())
    const r = await d.dispatch(call('get_fact_cards', { kinds: [VERDICT], scopes: [{ race_id: '2024_1' }] }))
    expect(r).toMatchObject({ status: 'error', reason: 'held', held: [{ kind: VERDICT, held_reason: 'Pit-call results are not available yet.' }] })
    expect(r.note).toContain("bundle:'stint_describe'")
    expect(JSON.stringify(r)).not.toMatch(/:PER|:VER|AX-18|33\.9/)
    expect(d.session.cards.size).toBe(0)
    expect([...d.session.heldOnly.keys()]).toEqual([VERDICT]) // the checker still sees the held kind
  })

  it('with a driver, it brings that driver’s stops and the cautions first, and one verdict card instead of one per stint', async () => {
    const d = createDispatcher(testDeps())
    const r = await d.dispatch(call('get_fact_cards', { kinds: [VERDICT], scopes: [{ race_id: '2024_1', driver_id: 'VER' }] }))
    expect(r.status).toBe('ok')
    expect(ids(r)).toEqual(['driver_race.pit_stops:2024_1:VER', 'race.cautions:2024_1', 'pit_strategy.verdict:2024_1:VER:1'])
    expect(JSON.stringify(r)).not.toMatch(/AX-18|33\.9/)
  })

  it('the stint_describe bundle without a driver says to name one', async () => {
    const d = createDispatcher(testDeps())
    const r = await d.dispatch(call('get_fact_cards', { bundle: 'stint_describe', scopes: [{ race_id: '2024_1' }] }))
    expect(r.note).toContain('No driver_id in the scope')
    expect(ids(r).filter((id) => id.startsWith('pit_strategy.'))).toEqual([])
  })

  it('the stint_describe bundle with a driver returns the stops, and held links carry no ticket or figure', async () => {
    const d = createDispatcher(testDeps())
    const r = await d.dispatch(call('get_fact_cards', { bundle: 'stint_describe', scopes: [{ race_id: '2024_1', driver_id: 'VER' }] }))
    expect(ids(r)).toContain('driver_race.pit_stops:2024_1:VER')
    expect(JSON.stringify(r)).not.toMatch(/AX-18|CO-\d|33\.9/)
  })

  it('live driver cards cut by the cap are said to be cut', async () => {
    const drivers = Array.from({ length: 12 }, (_, i) => `D${String.fromCharCode(65 + i)}X`)
    const base = demoCards.find((c) => c.id === 'driver_race.pit_stops:2024_1:VER')!
    const many = drivers.map((driver_id) => ({ ...base, id: `driver_race.pit_stops:2024_1:${driver_id}`, scope: { ...base.scope, driver_id } }))
    const d = createDispatcher(testDeps({ cards: createCardStore(many) }))
    const r = await d.dispatch(call('get_fact_cards', { kinds: ['driver_race.pit_stops'], scopes: [{ race_id: '2024_1' }] }))
    expect(r.cards_dropped).toBe(2)
    expect(r.note).toContain('add driver_id')
  })
})
