// AX-10 dispatcher: dispatch(call) -> ToolResult for the seven tools (AD2). Arguments are validated
// against the generated tool schemas first; an unknown tool, bad arguments or a refused call comes back
// as a ToolResult {status:'error', reason, allowed}. dispatch never throws to the model.
//
// Wiring (design 2.4/2.5, AX-10 spec step 1):
//   get_fact_cards   -> the card store; its `bundle` argument -> resolveBundle (AX-21), held stubs included
//   query_data       -> the AX-06 bounded builder only (injected as deps.queryData; never runLabQuery)
//   list_values      -> AX-02 (session cache here: a repeated query is not looked up twice)
//   compare_lap_times, make_chart -> AX-11 functions. make_chart takes {result_id, kind}: the dispatcher
//                      builds the chart spec from that result, so the model never writes one.
//   navigate, explain_page -> nav/assistantTools.ts
//
// No SQL, chart code or URL is built from model text here: SQL comes from the builder's catalogue
// compile, chart specs from stored results, URLs from routeParams.
import type { Card } from '../cards/card.types'
import { plainHeldReason } from '../cards/heldReason'
import { toModelProjection } from '../cards/project'
import { bundleTypes, resolveBundle, BUNDLE_MAX_CARDS } from '../prompt/bundles'
import { explainPage, explainablePageIds, navigate } from '../../nav/assistantTools'
import { makeChart as defaultMakeChart, type MakeChartResult } from '../charts/makeChart'
import type { CompareResult } from '../charts/compareLapTimes'
import type { ListValuesInput, ListValuesResult } from '../listValues'
import { getResult, rememberResult } from '../queryBuilder/store'
import type { QueryOutcome, QueryResult } from '../queryBuilder/types'
import type { CardStore, CardScopeQuery } from './cardStore'
import type { ToolCall, ToolResult } from './types'
import { normalizeArgs, validateArgs, type ToolDef } from './validateArgs'

export const TOOL_NAMES = ['get_fact_cards', 'query_data', 'list_values', 'compare_lap_times', 'make_chart', 'explain_page', 'navigate'] as const
export type ToolName = (typeof TOOL_NAMES)[number]

export interface KindInfo {
  kind: string
  /** Why every card of this kind is held, or null when the kind is live. */
  held_reason: string | null
}

export interface DispatcherDeps {
  /** The generated tool schemas (worker/src/generated/tools.ts TOOLS, the same ones the Worker sends). */
  tools: readonly ToolDef[]
  cards: CardStore
  listValues(input: ListValuesInput): Promise<ListValuesResult>
  queryData(req: unknown): Promise<QueryOutcome>
  /** AX-11. Absent: the tool answers not_available_yet. */
  compareLapTimes?(a: string, b: string, raceId: string): Promise<CompareResult>
  makeChart?(spec: unknown): MakeChartResult
  /** Registry kinds and their held reasons, for the "held card" refusal. Optional. */
  kinds?: readonly KindInfo[]
}

/** What the dispatcher saw this session; the loop feeds it to the checker and the grounding check. */
export interface SessionRecord {
  /** Full cards returned to the model, by id. */
  cards: Map<string, Card>
  /**
   * Held kinds asked for across many drivers: the model gets only the reason, not other drivers' cards. One card per
   * kind is kept here so the honesty checker still fires its held-card rules. Never shown, never a number source.
   */
  heldOnly: Map<string, Card>
  queryResults: QueryResult[]
  chartIds: string[]
  links: string[]
  listValuesCacheHits: number
  listValuesLookups: number
}

export interface Dispatcher {
  dispatch(call: ToolCall): Promise<ToolResult>
  session: SessionRecord
}

const err = (reason: string, allowed?: unknown): ToolResult => ({ status: 'error', reason, ...(allowed !== undefined ? { allowed } : {}) })

/** Told to the model when it asked about drivers without naming one. */
export const NAME_A_DRIVER =
  "No driver_id in the scope, so no driver's cards are picked for you. For one driver's pit stops and tyres call get_fact_cards({bundle:'stint_describe', scopes:[{race_id, driver_id}]})."
export const HELD_ALLOWED = 'No value is published for these yet. Give the held reason in plain words and the page link; no estimate.'

// ---- id resolution (get_fact_cards): the model sometimes passes a name where an id belongs.
const RACE_ID_SHAPE = /^\d{4}_\d{1,2}$/
const DRIVER_ID_SHAPE = /^[A-Z]{3}$/
// constructor_id is left alone: the cards carry the team's name of that season ("Red Bull Racing", "RB", "Alfa Romeo"),
// not the entity code, so there is no id form to resolve a name to.
const ID_KEYS = ['race_id', 'driver_id'] as const
type IdKey = (typeof ID_KEYS)[number]
const DOMAIN_OF: Record<IdKey, 'race' | 'driver'> = { race_id: 'race', driver_id: 'driver' }
const SHAPE_OF: Record<IdKey, RegExp> = { race_id: RACE_ID_SHAPE, driver_id: DRIVER_ID_SHAPE }
const MAX_CANDIDATES = 3

const foldText = (s: string): string =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()

/** "2023_Sao_Paulo", "2023 São Paulo", "sao_paulo_2023" -> { season: 2023, query: 'Sao Paulo' }. */
export function splitRaceName(raw: string): { season?: number; query: string } {
  const y = /(?<!\d)((?:19|20)\d{2})(?!\d)/.exec(raw)
  const rest = (y ? raw.replace(y[0], ' ') : raw).replace(/_/g, ' ').replace(/\bgrand prix\b|\bgp\b/gi, ' ').replace(/\s+/g, ' ').trim()
  return { season: y ? Number(y[1]) : undefined, query: rest }
}

function seasonOf(raceId: string | undefined): number | undefined {
  const m = raceId ? /^(\d{4})_\d{1,2}$/.exec(raceId) : null
  return m ? Number(m[1]) : undefined
}

export function createDispatcher(deps: DispatcherDeps): Dispatcher {
  const defs = new Map(deps.tools.map((t) => [t.function.name, t]))
  const kindInfo = new Map((deps.kinds ?? []).map((k) => [k.kind, k]))
  const session: SessionRecord = { cards: new Map(), heldOnly: new Map(), queryResults: [], chartIds: [], links: [], listValuesCacheHits: 0, listValuesLookups: 0 }
  const listCache = new Map<string, ListValuesResult>()
  const make = deps.makeChart ?? defaultMakeChart

  function projectCards(cards: Card[]): ToolResult {
    for (const c of cards) session.cards.set(c.id, c)
    return { status: 'ok', cards: cards.map(toModelProjection) }
  }

  interface Lookup {
    /** The canonical code, when the value is one already or exactly one entity matches it. */
    code?: string
    display?: string
    candidates: { code: string; display: string }[]
  }

  async function lookupId(key: IdKey, raw: string, season: number | undefined, exactOnly = false): Promise<Lookup> {
    const domain = DOMAIN_OF[key]
    const race = domain === 'race' ? splitRaceName(raw) : null
    const query = race ? race.query : raw.replace(/_/g, ' ').trim()
    const s = race?.season ?? season
    // An exact code first (a canonical-shaped id that the data knows needs no further work).
    const exact = await deps.listValues({ domain, query: raw, limit: 5 })
    const hit = exact.rows.find((r) => r.code === raw)
    if (hit) return { code: hit.code, display: hit.display, candidates: [] }
    if (!query) return { candidates: [] }
    // exactOnly: the value already has the shape of an id, so only the id itself counts as known; a near match is a candidate.
    const r = await deps.listValues({ domain, query, ...(s !== undefined ? { season: s } : {}), limit: 5 })
    const rows = r.rows.map((x) => ({ code: x.code, display: x.display, matched: x.aliases_matched }))
    const q = foldText(query)
    const exactName = rows.filter((x) => x.matched.some((m) => foldText(m) === q) || foldText(x.code) === q)
    const pick = rows.length === 1 ? rows[0] : exactName.length === 1 ? exactName[0] : undefined
    // A race name with no year could be any season: never pick one.
    if (pick && !exactOnly && !(domain === 'race' && s === undefined)) return { code: pick.code, display: pick.display, candidates: [] }
    return { candidates: rows.slice(0, MAX_CANDIDATES).map((x) => ({ code: x.code, display: x.display })) }
  }

  function unknownId(key: IdKey, raw: string, season: number | undefined, candidates: Lookup['candidates']): ToolResult {
    const domain = DOMAIN_OF[key]
    const race = domain === 'race' ? splitRaceName(raw) : null
    const named = (race ? race.query : raw.replace(/_/g, ' ').trim()).replace(/^\d+$/, '')
    const q = named || (domain === 'race' ? 'Bahrain' : domain === 'driver' ? 'Verstappen' : 'Red Bull')
    const s = race?.season ?? season
    const example = `{domain:'${domain}', query:'${q}'${domain === 'race' || s !== undefined ? `, season:${s ?? 2024}` : ''}}`
    return {
      status: 'error',
      reason: `unknown ${key}`,
      value: raw,
      hint: `look it up with list_values domain ${domain}, e.g. ${example}`,
      candidates: candidates.slice(0, MAX_CANDIDATES).map((c) => c.code),
    }
  }

  /** Replace race_id / driver_id / constructor_id values that are not in id form by the id they name (exactly one match), or return the refusal. */
  async function resolveScopes(scopes: CardScopeQuery[] | undefined): Promise<{ scopes: CardScopeQuery[] | undefined; resolved: Record<string, string>; error?: ToolResult }> {
    if (!scopes) return { scopes, resolved: {} }
    const resolved: Record<string, string> = {}
    const out: CardScopeQuery[] = []
    for (const sc of scopes) {
      const next: CardScopeQuery = { ...sc }
      const season = sc.season ?? seasonOf(sc.race_id) ?? (sc.race_id ? splitRaceName(sc.race_id).season : undefined)
      for (const key of ID_KEYS) {
        const raw = sc[key]
        if (typeof raw !== 'string' || SHAPE_OF[key].test(raw)) continue
        const r = await lookupId(key, raw, season)
        if (!r.code) return { scopes, resolved, error: unknownId(key, raw, season, r.candidates) }
        next[key] = r.code
        resolved[`${key} ${raw}`] = `${r.code}${r.display ? ` (${r.display})` : ''}`
      }
      out.push(next)
    }
    return { scopes: out, resolved }
  }

  /** An empty result for ids that look right: say so when the data does not know an id at all. */
  async function unknownIdIn(scopes: CardScopeQuery[] | undefined): Promise<ToolResult | null> {
    for (const sc of scopes ?? []) {
      const season = sc.season ?? seasonOf(sc.race_id)
      for (const key of ID_KEYS) {
        const raw = sc[key]
        if (typeof raw !== 'string') continue
        const r = await lookupId(key, raw, season, true)
        if (!r.code) return unknownId(key, raw, season, r.candidates)
      }
    }
    return null
  }

  async function getFactCards(args: { scopes?: CardScopeQuery[]; kinds?: string[]; bundle?: string }): Promise<ToolResult> {
    const rs = await resolveScopes(args.scopes)
    if (rs.error) return rs.error
    const a = { ...args, scopes: rs.scopes }
    const out = getFactCardsFor(a)
    if (Object.keys(rs.resolved).length && (out.status === 'ok' || out.status === 'no_data')) {
      out.resolved = rs.resolved
      out.note = [out.note, `Resolved ${Object.entries(rs.resolved).map(([k, v]) => `${k} -> ${v}`).join('; ')}. Use the id form next time.`].filter(Boolean).join(' ')
    }
    if (out.status === 'no_data' || (out.status === 'error' && out.reason === 'scope_incomplete')) {
      const bad = await unknownIdIn(a.scopes)
      if (bad) return bad
    }
    return out
  }

  function getFactCardsFor(a: { scopes?: CardScopeQuery[]; kinds?: string[]; bundle?: string }): ToolResult {
    const picked: Card[] = []
    const seen = new Set<string>()
    const take = (c: Card | undefined) => {
      if (c && !seen.has(c.id)) {
        seen.add(c.id)
        picked.push(c)
      }
    }
    const held: { kind: string; held_reason: string }[] = []
    let missing: string[] = []
    let bundleNote: string | undefined

    if (a.bundle) {
      if (!bundleTypes().includes(a.bundle)) return err(`"${a.bundle}" has no card recipe`, bundleTypes())
      const s = a.scopes?.[0] ?? {}
      const scope = { ...s, season: s.season ?? seasonOf(s.race_id) }
      const r = resolveBundle(a.bundle, scope, {
        expand: (p) => deps.cards.expand(p),
        has: (id) => deps.cards.has(id),
        teammateOf: (race, driver) => deps.cards.teammateOf(race, driver),
      })
      for (const id of r.ids) take(deps.cards.byId(id))
      held.push(...r.held)
      missing = r.missing_scope
      if (r.dropped.length) bundleNote = `${r.dropped.length} optional card(s) left out by the ${BUNDLE_MAX_CARDS}-card cap`
      if (picked.length === 0 && missing.length) {
        return err('scope_incomplete', { needs: 'the scope keys the recipe uses (race_id, driver_id; season for season recipes)', missing })
      }
    }

    const notes: string[] = []
    if (a.kinds?.length) {
      if (!a.scopes?.length) return err('scopes_required: give at least one scope (season, race_id, driver_id or constructor_id) with kinds')
      // A pit question: the verdict is held but the stops are published, so a driver's stops and the cautions come first.
      if (a.kinds.some((k) => k.startsWith('pit_strategy.'))) {
        for (const sc of a.scopes) {
          if (!sc.race_id || !sc.driver_id) continue
          take(deps.cards.byId(`driver_race.pit_stops:${sc.race_id}:${sc.driver_id}`))
          take(deps.cards.byId(`race.cautions:${sc.race_id}`))
        }
      }
      for (const sc of a.scopes) for (const c of deps.cards.find(sc, a.kinds)) take(c)
      for (const kind of a.kinds) {
        const info = kindInfo.get(kind)
        if (info?.held_reason && !picked.some((c) => c.kind === kind)) held.push({ kind, held_reason: info.held_reason })
      }
      if (trimHeld(picked, a.scopes, held)) notes.push(NAME_A_DRIVER)
    }

    if (!a.bundle && !a.kinds?.length) return err('give kinds (with scopes) or a bundle')
    if (a.bundle && missing.some((m) => m.includes('{driver_id}'))) notes.push(NAME_A_DRIVER)

    const total = picked.length
    const shown = picked.slice(0, BUNDLE_MAX_CARDS)
    // Held reasons are developer text: the model gets the plain sentence, once per kind.
    const heldPlain = [...new Map(held.map((h) => [h.kind, { kind: h.kind, held_reason: plainHeldReason(h.kind, h.held_reason) }])).values()]
    if (shown.length === 0) {
      if (heldPlain.length) return { status: 'error', reason: 'held', held: heldPlain, allowed: HELD_ALLOWED, ...(notes.length ? { note: notes.join(' ') } : {}) }
      return { status: 'no_data', reason: 'no card matches that scope' }
    }
    const out = projectCards(shown)
    if (heldPlain.length) out.held = heldPlain
    if (total > shown.length) {
      out.cards_dropped = total - shown.length
      const dropped = picked.slice(BUNDLE_MAX_CARDS)
      if (a.kinds?.length && !a.scopes?.some((s) => s.driver_id) && dropped.some((c) => c.scope.driver_id) && !notes.includes(NAME_A_DRIVER)) {
        notes.push(`${dropped.length} cards did not fit the ${BUNDLE_MAX_CARDS}-card cap, so a driver you want may be missing: add driver_id to the scope.`)
      }
    }
    if (missing.length) out.missing_scope = missing
    if (bundleNote) notes.unshift(bundleNote)
    if (notes.length) out.note = notes.join(' ')
    return out
  }

  /**
   * The held pit-call kinds come one card per stint, with no value, only a reason: more than one per driver and race
   * spends the 10 slots on repeats. When no driver or team was named and such a kind spans several drivers, none of
   * its cards is returned (the model was reading other drivers' stubs as the answer): it gets the reason once.
   * Returns true when that happened. Mutates `picked` and `held`. Other kinds are left as they are.
   */
  function trimHeld(picked: Card[], scopes: CardScopeQuery[], held: { kind: string; held_reason: string }[]): boolean {
    const named = scopes.some((s) => s.driver_id !== undefined || s.constructor_id !== undefined)
    const driversOf = new Map<string, Set<string>>()
    const stub = (c: Card) => c.status === 'held' && c.kind.startsWith('pit_strategy.') && !!c.scope.driver_id
    for (const c of picked) {
      if (!stub(c) || !c.scope.driver_id) continue
      let set = driversOf.get(c.kind)
      if (!set) driversOf.set(c.kind, (set = new Set()))
      set.add(c.scope.driver_id)
    }
    let unnamed = false
    const seen = new Set<string>()
    const kept = picked.filter((c) => {
      if (!stub(c)) return true
      if (!named && (driversOf.get(c.kind)?.size ?? 0) > 1) {
        unnamed = true
        if (!session.heldOnly.has(c.kind)) {
          session.heldOnly.set(c.kind, c)
          held.push({ kind: c.kind, held_reason: c.held_reason ?? '' })
        }
        return false
      }
      const key = `${c.kind}|${c.scope.driver_id}|${c.scope.race_id ?? c.scope.season}`
      if (seen.has(key)) return false
      seen.add(key)
      return true
    })
    picked.splice(0, picked.length, ...kept)
    return unnamed
  }

  async function listValues(a: ListValuesInput): Promise<ToolResult> {
    const key = JSON.stringify([a.domain, (a.query ?? '').toLowerCase().trim(), a.season ?? null, a.limit ?? null])
    const hit = listCache.get(key)
    if (hit) {
      session.listValuesCacheHits++
      return { ...hit, cached: true }
    }
    session.listValuesLookups++
    const r = await deps.listValues(a)
    listCache.set(key, r)
    return { ...r }
  }

  async function queryData(a: unknown): Promise<ToolResult> {
    const out = await deps.queryData(a)
    if (out.status === 'ok') {
      rememberResult(out)
      session.queryResults.push(out)
      return { ...out }
    }
    if (out.status === 'no_data') return { status: 'no_data', reason: out.reason, view: out.view }
    return { status: 'error', reason: `${out.code}: ${out.message}`, field: out.field, ...(out.allowed ? { allowed: out.allowed } : {}) }
  }

  function chart(a: { result_id: string; kind?: 'line' | 'bar' | 'scatter' }): ToolResult {
    const r = getResult(a.result_id)
    if (!r) return err('result_id is not a query_data result from this session; call query_data first')
    const x = r.group_by[0]
    if (!x) return err('that result has no group_by column to put on the x axis; query with group_by first')
    const numericX = r.rows.every((row) => typeof row[x] === 'number')
    const type = a.kind ?? (numericX ? 'line' : 'bar')
    const label = `${r.aggregate.fn} of ${r.aggregate.col}`.slice(0, 80)
    const plain = (s: string) => s.replace(/^qv_/, '').replace(/_/g, ' ')
    const heading = `${plain(label)} by ${plain(x)}`
    const out = make({
      type,
      title: `${heading.charAt(0).toUpperCase()}${heading.slice(1)}`.slice(0, 80),
      x: { col: x, label: x.replace(/_/g, ' ').slice(0, 80) },
      y: { col: 'value', label },
      series: [{ result_id: r.result_id, label: label.slice(0, 80), x_col: x, y_col: 'value' }],
    })
    if (out.status === 'ok') session.chartIds.push(out.chart_id)
    return { ...out }
  }

  async function run(name: string, args: Record<string, unknown>): Promise<ToolResult> {
    switch (name as ToolName) {
      case 'get_fact_cards':
        return getFactCards(args as Parameters<typeof getFactCards>[0])
      case 'query_data':
        return queryData(args)
      case 'list_values':
        return listValues(args as unknown as ListValuesInput)
      case 'compare_lap_times': {
        if (!deps.compareLapTimes) return err('not_available_yet')
        const r = await deps.compareLapTimes(String(args.driver_a), String(args.driver_b), String(args.race_id))
        if (r.status === 'ok') session.chartIds.push(r.chart_id)
        return { ...r }
      }
      case 'make_chart':
        return chart(args as { result_id: string; kind?: 'line' | 'bar' | 'scatter' })
      case 'explain_page': {
        const r = explainPage(String(args.page))
        return r.ok
          ? { status: 'ok', page_id: r.pageId, title: r.title, summary: r.summary }
          : err(`No summary for "${String(args.page)}"`, explainablePageIds)
      }
      case 'navigate': {
        const r = navigate(String(args.route), (args.params as Record<string, unknown> | undefined) ?? {})
        if (r.ok) {
          session.links.push(r.url)
          return { status: 'ok', url: r.url }
        }
        return err(r.error, r.allowed)
      }
      default:
        return err('unknown tool', [...TOOL_NAMES])
    }
  }

  return {
    session,
    async dispatch(call) {
      const def = defs.get(call.name)
      if (!def || !(TOOL_NAMES as readonly string[]).includes(call.name)) return err('unknown tool', [...TOOL_NAMES])
      const args = normalizeArgs(def, call.arguments)
      const bad = validateArgs(def, args)
      if (bad) return err(bad.reason, bad.allowed)
      try {
        return await run(call.name, args as Record<string, unknown>)
      } catch (e) {
        return err(`tool_failed: ${e instanceof Error ? e.message.slice(0, 120) : 'error'}`)
      }
    },
  }
}
