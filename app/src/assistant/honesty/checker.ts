// AI-02 honesty checker. Given a drafted answer and the fact cards it used, report which
// policy rules fired and whether each answer carries the required wording and avoids the
// forbidden claim. The rules are data (policy.json); this file only evaluates them.
//
// Verdicts per rule:
//   not_fired  no trigger held
//   pass       fired; every required group matched and no forbidden pattern matched
//   fail       fired; a required group is missing or a forbidden pattern matched
//   pending    fired, but the rule waits on an owner ruling (status pending_ruling)
// An answer passes overall when no active rule fails. Pending hits are listed separately.
import policyData from './policy.json'

export type { Card } from '../cards/card.types'

/** The flat card shape the policy triggers read. Loose on purpose: unknown fields are allowed and
 *  read by dotted path. The schema'd card is `Card` in ../cards/card.types.ts (AX-01); convert it
 *  with `toCheckerCard` from ../cards/project.ts, which flattens n, page, source and versions. */
export interface FactCard {
  id: string
  metric: string
  value?: number | string | boolean | null
  unit?: string
  n?: number | null
  n_unit?: string
  interval?: { low: number; high: number; kind: string; level?: number } | null
  scope?: Record<string, unknown>
  source_table?: string
  source_page?: string
  model_version?: string
  caveats?: string[]
  [field: string]: unknown
}

export interface CheckInput {
  question?: string
  answer: string
  cards: FactCard[]
}

type Op = 'eq' | 'ne' | 'lt' | 'lte' | 'gt' | 'gte' | 'in' | 'has' | 'matches'

export interface CardPredicate {
  field: string
  op: Op
  value: unknown
}

export type Trigger =
  | { card: CardPredicate[] }
  | { question: string }
  | { answer: string }
  | {
      cards_span_eras: {
        metric_matches: string
        season_field: string
        eras: [number, number][]
      }
    }
  | {
      /** AX-09: fires when at least `min` distinct non-null values of `field` (dotted path)
       *  appear across the supplied cards, e.g. two different skill measures in one answer. */
      cards_distinct_values: {
        field: string
        min: number
        /** AX-21: count only cards whose dotted `field` equals `eq` (e.g. one shared-input group). */
        where?: { field: string; eq: unknown }
      }
    }

export interface SourceRef {
  file: string
  line: number | null
  quote: string
  /** The quote lives only in an uncommitted file. It is checked against git HEAD, and is
   *  reported as todo (not failed) until it is committed. Only allowed on pending_ruling rules. */
  pending_commit?: boolean
}

export type Verdict = 'not_fired' | 'pass' | 'fail' | 'pending'

export interface PolicyExample {
  name: string
  expect: Verdict
  input: CheckInput
}

export interface Rule {
  code: string
  kind: string
  status: 'active' | 'pending_ruling'
  ruling?: string
  applies_to: { pages: string[]; metrics: string[] }
  condition: string
  parameters?: Record<string, unknown>
  options?: string[]
  triggers: Trigger[]
  required_wording: { description: string; all_of: string[][] }
  /** scope 'citing_sentences': test the patterns only on the answer's sentences that cite a card
   *  which fired this rule (answers cite card ids beside every number), so a rule about one card's
   *  wording does not trip on another card's legitimate wording in the same answer. Default: the
   *  whole answer. */
  forbidden_claim: { description: string; patterns: string[]; scope?: 'answer' | 'citing_sentences' }
  sources: SourceRef[]
  examples: PolicyExample[]
}

export interface Contradiction {
  id: string
  topic: string
  claims: SourceRef[]
  note: string
}

export interface Policy {
  schema_version: number
  policy_id: string
  kinds: Record<string, string>
  rules: Rule[]
  contradictions: Contradiction[]
}

export const policy = policyData as unknown as Policy

export interface RuleResult {
  code: string
  kind: string
  status: Rule['status']
  verdict: Verdict
  /** Human-readable reasons the rule fired (trigger and card id). */
  fired_by: string[]
  /** Required groups with no match, as their description plus the group's patterns. */
  missing_wording: string[][]
  /** Forbidden patterns that matched, with the matched text. */
  forbidden_hits: { pattern: string; text: string }[]
}

export interface CheckReport {
  ok: boolean
  failed: string[]
  pending: string[]
  results: RuleResult[]
}

const rx = (pattern: string): RegExp => new RegExp(pattern, 'iu')

function getPath(obj: unknown, path: string): unknown {
  let cur: unknown = obj
  for (const key of path.split('.')) {
    if (cur === null || typeof cur !== 'object') return undefined
    cur = (cur as Record<string, unknown>)[key]
  }
  return cur
}

function testPredicate(card: FactCard, p: CardPredicate): boolean {
  const v = getPath(card, p.field)
  switch (p.op) {
    case 'eq':
      return v === p.value
    case 'ne':
      return v !== p.value
    case 'lt':
      return typeof v === 'number' && v < (p.value as number)
    case 'lte':
      return typeof v === 'number' && v <= (p.value as number)
    case 'gt':
      return typeof v === 'number' && v > (p.value as number)
    case 'gte':
      return typeof v === 'number' && v >= (p.value as number)
    case 'in':
      return Array.isArray(p.value) && (p.value as unknown[]).includes(v)
    case 'has':
      return Array.isArray(v) && (v as unknown[]).includes(p.value)
    case 'matches':
      return typeof v === 'string' && rx(String(p.value)).test(v)
  }
}

function eraOf(season: number, eras: [number, number][]): number {
  return eras.findIndex(([lo, hi]) => season >= lo && season <= hi)
}

function evalTrigger(t: Trigger, input: CheckInput): string[] {
  if ('card' in t) {
    return input.cards
      .filter((c) => t.card.every((p) => testPredicate(c, p)))
      .map((c) => `card ${c.id}: ${t.card.map((p) => `${p.field} ${p.op} ${JSON.stringify(p.value)}`).join(' and ')}`)
  }
  if ('question' in t) {
    return input.question && rx(t.question).test(input.question) ? ['question matches'] : []
  }
  if ('answer' in t) {
    return rx(t.answer).test(input.answer) ? ['answer matches'] : []
  }
  if ('cards_distinct_values' in t) {
    const { field, min, where } = t.cards_distinct_values
    const seen = new Map<string, string>()
    for (const c of input.cards) {
      if (where && getPath(c, where.field) !== where.eq) continue
      const v = getPath(c, field)
      if (v === null || v === undefined) continue
      const key = JSON.stringify(v)
      if (!seen.has(key)) seen.set(key, c.id)
    }
    return seen.size >= min
      ? [`cards ${[...seen.values()].join(', ')} carry ${seen.size} distinct ${field} values: ${[...seen.keys()].join(', ')}`]
      : []
  }
  const { metric_matches, season_field, eras } = t.cards_span_eras
  const hit = input.cards.filter((c) => rx(metric_matches).test(c.metric))
  const seen = new Map<number, string>()
  for (const c of hit) {
    const season = getPath(c, season_field)
    if (typeof season !== 'number') continue
    const era = eraOf(season, eras)
    if (era >= 0 && !seen.has(era)) seen.set(era, c.id)
  }
  return seen.size > 1 ? [`cards ${[...seen.values()].join(', ')} span ${seen.size} eras`] : []
}

/** Card ids named by card-trigger reasons ("card <id>: ..."; ids contain no spaces). */
function firedCardIds(fired_by: string[]): string[] {
  return fired_by.filter((f) => f.startsWith('card ') && f.indexOf(': ') > 5).map((f) => f.slice(5, f.indexOf(': ')))
}

/** The answer's sentences that cite one of `ids` ("[card <id>]"), joined; '' when none does.
 *  Sentences split at . ! ? followed by whitespace, so decimals like -0.43 stay whole. */
export function citingSentences(answer: string, ids: string[]): string {
  if (ids.length === 0) return ''
  return answer
    .split(/(?<=[.!?])\s+/u)
    .filter((sent) => ids.some((id) => sent.includes(`card ${id}`)))
    .join(' ')
}

/**
 * The same words typed with typographic characters ("re\u2011measured", "team\u2019s", a no-break space) are the same
 * words: models write them, and the patterns are written in plain ones. Applied to the question and the answer before
 * every trigger, required group and forbidden pattern, so a forbidden claim cannot hide behind them either.
 */
export function plainTypography(text: string): string {
  return text.replace(/[\u2010\u2011]/g, '-').replace(/[\u00a0\u2009\u202f]/g, ' ').replace(/\u2019/g, "'")
}

export function checkRule(rule: Rule, raw: CheckInput): RuleResult {
  const input: CheckInput = { ...raw, answer: plainTypography(raw.answer), ...(raw.question !== undefined ? { question: plainTypography(raw.question) } : {}) }
  const fired_by = rule.triggers.flatMap((t) => evalTrigger(t, input))
  const base = { code: rule.code, kind: rule.kind, status: rule.status, fired_by, missing_wording: [], forbidden_hits: [] }
  if (fired_by.length === 0) return { ...base, verdict: 'not_fired' }
  if (rule.status === 'pending_ruling') return { ...base, verdict: 'pending' }

  const missing_wording = rule.required_wording.all_of.filter((group) => !group.some((p) => rx(p).test(input.answer)))
  const scoped = rule.forbidden_claim.scope === 'citing_sentences' ? citingSentences(input.answer, firedCardIds(fired_by)) : input.answer
  const forbidden_hits = rule.forbidden_claim.patterns.flatMap((p) => {
    const m = rx(p).exec(scoped)
    return m ? [{ pattern: p, text: m[0] }] : []
  })
  const verdict: Verdict = missing_wording.length === 0 && forbidden_hits.length === 0 ? 'pass' : 'fail'
  return { ...base, verdict, missing_wording, forbidden_hits }
}

/** Check a drafted answer against every rule in the policy (or a supplied rule list). */
export function checkAnswer(input: CheckInput, rules: Rule[] = policy.rules): CheckReport {
  const results = rules.map((r) => checkRule(r, input))
  const failed = results.filter((r) => r.verdict === 'fail').map((r) => r.code)
  const pending = results.filter((r) => r.verdict === 'pending').map((r) => r.code)
  return { ok: failed.length === 0, failed, pending, results }
}

/** Rule count by kind, for the AI-02 output. */
export function countByKind(rules: Rule[] = policy.rules): Record<string, number> {
  const out: Record<string, number> = {}
  for (const r of rules) out[r.kind] = (out[r.kind] ?? 0) + 1
  return out
}
