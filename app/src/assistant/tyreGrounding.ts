// Tyre and pit-stop grounding: the part of an answer the number and name checks cannot see. A real run invented
// "a three-stop race, soft-medium-hard" with no lookup: the number check does not read number words, and a compound
// is neither a number nor a name.
//
// Compounds: every compound the answer names as a tyre must appear in a card, a query result or an earlier shown
// answer. A dash or arrow sequence ("soft-hard-soft") must also run in the order some source gives it, when a source
// gives any order. Stop counts: "three-stop", "2 stops", "pitted twice" must match a count a source states.
// A compound or count the user typed is excused only in a sentence that negates it ("it was not a three-stop").
//
// Not checked: which driver or stint a compound belongs to (any card's compound counts), the order of a comma list
// ("soft, hard, soft"), and a compound word used in a way none of the patterns below reads as a tyre.
import type { Card } from './cards/card.types'
import type { FactCard } from './honesty/checker'

type CardLike = Card | FactCard

export interface TyreSources {
  cards?: readonly CardLike[]
  results?: readonly unknown[]
  /** Earlier answers that were shown: what they say is already checked. */
  texts?: readonly string[]
  /** The current question. */
  question?: string
}

export interface UngroundedTyre {
  kind: 'compound' | 'sequence' | 'stops'
  text: string
  index: number
  note: string
}

/** Same length as the input, so indices stay valid: every dash is "-", every odd space is " ". */
export function plainChars(s: string): string {
  return s.replace(/[\u2010-\u2015\u2212]/g, '-').replace(/[\u00a0\u2009\u202f]/g, ' ').replace(/[\u2018\u2019]/g, "'")
}

const WORD = String.raw`(?:super[- ]?soft|ultra[- ]?soft|hyper[- ]?soft|soft|medium|hard|intermediate|inter|full[- ]wet|wet)`
const W = String.raw`(?<![A-Za-z])${WORD}s?(?![A-Za-z])`
/** Joins two compounds of one run: "soft-hard", "soft → hard", "soft, medium and hard", "soft then hard". */
const SEP = String.raw`(?:\*\*)?(?:\s*(?:->|=>|[-→>/])\s*|\s*,\s*(?:(?:and|then)\s+)?|\s+(?:and|then|to|followed by)\s+)(?:(?:the|a)\s+)?(?:\*\*)?`
const RUN = new RegExp(`${W}(?:${SEP}${W})+`, 'gi')
const ONE = new RegExp(W, 'gi')
/** An ordered run is written with dashes or arrows only. */
const ORDERED = new RegExp(`${W}(?:(?:\\*\\*)?\\s*(?:->|=>|[-→>])\\s*(?:\\*\\*)?${W})+`, 'gi')
const SINGLE: RegExp[] = [
  new RegExp(String.raw`(?<![A-Za-z])${WORD}s?(?=(?:\*\*)?[- ](?:(?:compound|tyre|tire)s?|stint|rubber|set)(?![A-Za-z]))`, 'gi'),
  /(?<![A-Za-z])(?:softs|mediums|hards|inters|intermediates?|super[- ]?softs?|ultra[- ]?softs?|hyper[- ]?softs?)(?![A-Za-z])/gi,
  new RegExp(
    String.raw`(?<=(?:\b(?:on|onto|to|fitted|used|using|took|switched|started|compound|tyres?|tires?)\b:?\s+(?:(?:the|a|some|new|fresh|used|scrubbed)\s+)*(?:\*\*)?))${WORD}(?=(?:\*\*)?\s*(?:[.,;:)!?|]|$)|(?:\*\*)?\s+(?:for|until|from|before|after|and then|at)\b)`,
    'gim',
  ),
  /(?<![A-Za-z_])(?:SUPERSOFT|ULTRASOFT|HYPERSOFT|SOFT|MEDIUM|HARD|INTERMEDIATE|WET)(?![A-Za-z_])/g,
]

const canon = (w: string): string => {
  const k = w.toUpperCase().replace(/[- ]/g, '').replace(/S$/, '')
  return k === 'INTER' ? 'INTERMEDIATE' : k === 'FULLWET' ? 'WET' : k
}

export interface CompoundMention {
  text: string
  index: number
  compound: string
}

/** The tyre compounds `text` names as tyres. */
export function compoundsIn(text: string): CompoundMention[] {
  const t = plainChars(text)
  const at = new Map<number, CompoundMention>()
  const add = (word: string, index: number) => at.set(index, { text: text.slice(index, index + word.length), index, compound: canon(word) })
  for (const run of t.matchAll(RUN)) for (const x of run[0].matchAll(ONE)) add(x[0], run.index + x.index)
  for (const rx of SINGLE) for (const x of t.matchAll(rx)) add(x[0], x.index)
  return [...at.values()].sort((a, b) => a.index - b.index)
}

function orderedRuns(text: string): { text: string; index: number; compounds: string[] }[] {
  const out: { text: string; index: number; compounds: string[] }[] = []
  for (const run of plainChars(text).matchAll(ORDERED)) {
    out.push({ text: run[0], index: run.index, compounds: [...run[0].matchAll(ONE)].map((x) => canon(x[0])) })
  }
  return out
}

const NUMBER_WORDS: Record<string, number> = { zero: 0, one: 1, single: 1, once: 1, two: 2, double: 2, twice: 2, three: 3, triple: 3, thrice: 3, four: 4, five: 5, six: 6, seven: 7 }
const COUNT = String.raw`(?:\d{1,2}|zero|one|single|two|double|three|triple|four|five|six|seven)`
const STOP_COUNTS: RegExp[] = [
  new RegExp(String.raw`(?<![A-Za-z0-9.:_])(?<!\blaps? )(${COUNT})(?:\*\*)?[- ]+(?:\*\*)?(?:pit[- ]?)?stop(?:s|per)?(?![A-Za-z])`, 'gi'),
  new RegExp(String.raw`\b(?:pitted|stopped|boxed)\s+(?:\*\*)?(once|twice|thrice)\b`, 'gi'),
  new RegExp(String.raw`\b(?:pitted|stopped|boxed)\s+(?:\*\*)?(${COUNT})(?:\*\*)?\s+times\b`, 'gi'),
  new RegExp(String.raw`\b(?:number of (?:pit[- ]?)?stops|pit[- ]?stops?(?: count)?)(?:\*\*)?\s*:\s*(?:\*\*)?(${COUNT})(?![\d.])`, 'gi'),
]

export function stopCountsIn(text: string): { text: string; index: number; count: number }[] {
  const t = plainChars(text)
  const out: { text: string; index: number; count: number }[] = []
  for (const rx of STOP_COUNTS) {
    for (const x of t.matchAll(rx)) {
      const w = x[1].toLowerCase()
      const count = /^\d+$/.test(w) ? Number(w) : NUMBER_WORDS[w]
      // A larger number before "stops" is a total over many races, which the number check covers.
      if (count <= 7) out.push({ text: text.slice(x.index, x.index + x[0].length), index: x.index, count })
    }
  }
  return out.sort((a, b) => a.index - b.index)
}

function stringsOf(v: unknown, into: string[], depth = 0): void {
  if (depth > 8) return
  if (typeof v === 'string') into.push(v)
  else if (Array.isArray(v)) for (const x of v) stringsOf(x, into, depth + 1)
  else if (v && typeof v === 'object') for (const x of Object.values(v)) stringsOf(x, into, depth + 1)
}

function numbersOf(v: unknown, into: Set<number>, depth = 0): void {
  if (depth > 8) return
  if (typeof v === 'number') into.add(v)
  else if (Array.isArray(v)) for (const x of v) numbersOf(x, into, depth + 1)
  else if (v && typeof v === 'object') for (const x of Object.values(v)) numbersOf(x, into, depth + 1)
}

function sentenceAround(text: string, at: number): string {
  let start = 0
  for (const x of text.matchAll(/(?<=[.!?])\s+|\n/g)) {
    if (x.index + x[0].length <= at) start = x.index + x[0].length
    else break
  }
  const end = text.slice(at).search(/[.!?](?:\s|$)|\n/)
  return text.slice(start, end < 0 ? text.length : at + end + 1)
}

const CITATIONS = /\b[a-z][a-z0-9_]*(?:\.[a-z0-9_]+)+:[A-Za-z0-9_:.*-]+/g

const NEGATED = /\b(no|not|never|cannot|without|neither|nor)\b|n['’]t\b/i

/** Compounds, compound orders and stop counts in `answer` that no source supports. Empty means grounded. */
export function findUngroundedTyres(answer: string, sources: TyreSources): UngroundedTyre[] {
  const compounds = new Set<string>()
  const orders: string[] = []
  const counts = new Set<number>()
  const read = (s: string) => {
    for (const m of compoundsIn(s)) compounds.add(m.compound)
    for (const r of orderedRuns(s)) orders.push(`|${r.compounds.join('|')}|`)
    for (const c of stopCountsIn(s)) counts.add(c.count)
  }
  for (const c of sources.cards ?? []) {
    const o = c as Record<string, unknown>
    // What a card is about is not a figure: a held tyre card still names its tyre.
    const scope = (o.scope ?? {}) as { compound?: unknown }
    if (typeof scope.compound === 'string') compounds.add(canon(scope.compound))
    if (o.status === 'held') continue
    const strs: string[] = []
    for (const f of ['value', 'display', 'unavailable_reason']) stringsOf(o[f], strs)
    strs.forEach(read)
    if (/pit_stops/.test(`${String(o.kind ?? '')} ${String(o.id ?? '')}`) && typeof o.value === 'number') counts.add(o.value)
  }
  for (const r of sources.results ?? []) {
    const strs: string[] = []
    stringsOf(r, strs)
    for (const s of strs) {
      read(s)
      if (new RegExp(`^${WORD}$`, 'i').test(s)) compounds.add(canon(s))
    }
    numbersOf(r, counts)
  }
  for (const t of sources.texts ?? []) read(t)

  const q = sources.question ?? ''
  const askedCompounds = new Set(compoundsIn(q).map((m) => m.compound))
  const askedCounts = new Set(stopCountsIn(q).map((c) => c.count))
  const out: UngroundedTyre[] = []
  // A card id in a citation is not prose.
  const prose = answer.replace(CITATIONS, (x) => ' '.repeat(x.length))
  for (const m of compoundsIn(prose)) {
    if (compounds.has(m.compound)) continue
    if (askedCompounds.has(m.compound) && NEGATED.test(sentenceAround(answer, m.index))) continue
    out.push({ kind: 'compound', text: m.text, index: m.index, note: `No source gives the ${m.compound.toLowerCase()} tyre` })
  }
  if (orders.length) {
    for (const r of orderedRuns(prose)) {
      // A run with an unsupported compound is already reported above.
      if (r.compounds.some((c) => !compounds.has(c))) continue
      if (orders.some((o) => o.includes(`|${r.compounds.join('|')}|`))) continue
      out.push({ kind: 'sequence', text: r.text, index: r.index, note: `No source gives the tyres in the order ${r.compounds.join('-').toLowerCase()}` })
    }
  }
  for (const c of stopCountsIn(prose)) {
    if (counts.has(c.count)) continue
    if (askedCounts.has(c.count) && NEGATED.test(sentenceAround(answer, c.index))) continue
    out.push({ kind: 'stops', text: c.text, index: c.index, note: `No source gives ${c.count} as a count of stops` })
  }
  return out.sort((a, b) => a.index - b.index)
}
