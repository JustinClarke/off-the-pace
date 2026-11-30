// The release gate: an answer that makes factual claims with no supporting data is never shown. After the repair
// turn the loop asks this module why the final draft may not be shown; any reason means the text is dropped and the
// reader gets WITHHELD_ANSWER instead.
//
// Two cases, decided by what the tools and cards returned, never by what the model says about itself:
//   1. This turn has data (a card on screen or fetched that is not held, or a query, comparison or chart result):
//      every number, driver or team name, race, tyre compound, tyre order and stop count must be grounded
//      (grounding.ts, nameGrounding.ts, tyreGrounding.ts).
//   2. This turn has none: on top of (1), the text may carry no fact of its own (claimsWithoutData). Digits, number
//      words, compounds and names must come from an earlier shown answer or from text a tool returned, or be the
//      user's own words inside a refusal or a question. Card ids and web links must exist. When nothing at all backs
//      the answer (no earlier result the question stays on, no page notes, no link, and the question is not about the
//      assistant itself), every sentence must also be a refusal, a question or an offer of help.
//
// The wording tests only ever make the gate stricter, or let through a sentence that states nothing.
//
// Not checked, so still the model's word: prose claims next to real but unrelated data ("it rained" beside a pit
// card), who a number or compound belongs to, number words other than stop counts when there is data, and, when
// there is no data, a claim worded as a refusal that uses only the user's own words.
import type { Card } from '../cards/card.types'
import { PIT_SENTENCE } from '../cards/heldReason'
import { extractAnswerNumbers, findUngroundedNumbers, numberMatches, sourceNumbersOfCard } from '../grounding'
import type { EntityRow } from '../listValues'
import { namesMentioned, namesSupported, racesMentioned } from '../nameGrounding'
import { compoundsIn, plainChars, stopCountsIn } from '../tyreGrounding'
import type { HistoryTurn } from './budget'

/** The one message shown in place of a withheld answer. */
export const WITHHELD_ANSWER =
  'I couldn’t back that answer with this site’s data, so I’m not showing it. Try again, and name the race, year and driver if you can.'

export type WithholdReason =
  /** The model returned no text. */
  | 'empty'
  | 'ungrounded_number'
  | 'ungrounded_name'
  | 'wrong_race'
  | 'ungrounded_tyres'
  /** No data this turn, and the text states something anyway. */
  | 'claims_without_data'
  /** No data this turn, and the text says something a rule forbids. */
  | 'forbidden_without_data'
  /** The first draft invented facts with no lookup at all; its rewrite had no data either. */
  | 'invented_without_lookup'

export interface Evidence {
  cards: Card[]
  results: unknown[]
}

// ---- earlier turns ----------------------------------------------------------

/** What a shown answer rested on: the cards it cites or takes a number from, and its query results. */
export function evidenceOfAnswer(answer: string, cards: readonly Card[], results: readonly unknown[]): Evidence | undefined {
  const numbers = extractAnswerNumbers(answer).map((n) => ({ ...n, value: Math.abs(n.value) }))
  const used = cards.filter(
    (c) => c.status !== 'held' && (answer.includes(c.id) || sourceNumbersOfCard(c).some((s) => numbers.some((n) => numberMatches(n, s)))),
  )
  return used.length || results.length ? { cards: used, results: [...results] } : undefined
}

const YEARS = /(?<![\d_])(?:19|20)\d{2}(?![\d_])/g

/**
 * Whether the question stays on what the earlier answers rested on. A follow-up that brings in a driver, race or
 * season those cards do not cover needs data of its own.
 */
export function followUpIsCovered(question: string, prior: Evidence, priorAnswers: readonly string[], entities: readonly EntityRow[] | undefined): boolean {
  if (!prior.cards.length && !prior.results.length) return false
  const said = [...priorAnswers, ...prior.results.map((r) => JSON.stringify(r))].join('\n')
  const supported = namesSupported(prior.cards, entities)
  for (const m of namesMentioned(said, entities)) for (const k of m.keys) supported.add(k)
  if (namesMentioned(question, entities).some((m) => !m.keys.some((k) => supported.has(k)))) return false
  const raceIds = new Set([...prior.cards.map((c) => c.scope.race_id), ...[...said.matchAll(/\b\d{4}_\d{1,2}\b/g)].map((x) => x[0])])
  const races = racesMentioned(question, entities)
  if (races.length && !races.some((r) => raceIds.has(r))) return false
  const seasons = new Set([...prior.cards.map((c) => String(c.scope.season)), ...[...said.matchAll(YEARS)].map((x) => x[0])])
  return [...question.matchAll(YEARS)].every((y) => seasons.has(y[0]))
}

// ---- claims with no data ----------------------------------------------------

export type ClaimType = 'number' | 'count_word' | 'compound' | 'name' | 'citation' | 'link' | 'affirmation' | 'event' | 'assertion'

export interface Claim {
  type: ClaimType
  text: string
}

/** Claim types that are facts made up outright, not just a sentence the gate cannot class. */
const SPECIFIC: ReadonlySet<ClaimType> = new Set(['number', 'count_word', 'compound', 'name', 'citation', 'link'])

/** Whether the claims include a specific the user did not supply: repeating a name from the question invents nothing. */
export function inventsSpecifics(claims: readonly Claim[], question: string, entities: readonly EntityRow[] | undefined): boolean {
  const asked = new Set(namesMentioned(question, entities).flatMap((m) => m.keys))
  return claims.some((c) => SPECIFIC.has(c.type) && !(c.type === 'name' && namesMentioned(c.text, entities).some((m) => m.keys.some((k) => asked.has(k)))))
}

export interface ClaimContext {
  question: string
  entities?: readonly EntityRow[]
  /** Earlier shown answers the question stays on, and page notes returned this turn: they can back facts. */
  support: readonly string[]
  /** Reasons the tools gave (held, unavailable): repeating one is not a claim, and it backs nothing else. */
  quotable?: readonly string[]
  /** Cards that support names and citations: earlier answers' cards and this turn's held cards. */
  cards?: readonly Card[]
  /**
   * Codes and names a list_values lookup returned: a sentence that only says what a name or code refers to may use them,
   * and they may be offered back in a question or a refusal.
   */
  listed?: readonly string[]
  /** Every sentence must be a refusal, a question or an offer of help. */
  strict: boolean
  /** The question is about the assistant: its answer may describe what can be asked, with example ids. */
  aboutAssistant?: boolean
}

type ClauseKind = 'question' | 'limit' | 'help' | 'label' | 'statement'

/** The assistant, the site or the data saying what it cannot do or does not hold. A bare "did not" or "has no" is a claim. */
const LIMIT = new RegExp(
  [
    String.raw`\b(?:i|we)\b[^.]{0,60}?\b(?:can ?not|can't|couldn't|could not|don't|do not|didn't|did not|am not|'m not|only|unable|haven't|have not|wasn't able|won't|will not|need)\b`,
    String.raw`\b(?:i|we) have no\b`,
    String.raw`\b(?:i'm|i am) (?:sorry|unable|not)\b`,
    String.raw`^(?:sorry|unfortunately),? (?:i|we|there|no|that|this)\b`,
    String.raw`\bunavailable\b`,
    String.raw`\bnot (?:(?:yet|currently|presently) )?(?:available|published|covered|included|computed|measured|supported|held|something|possible|a verdict|part of)\b`,
    String.raw`\b(?:isn't|aren't|wasn't|is not|are not) (?:(?:yet|currently|presently) )?(?:available|published|covered|included|computed|measured|supported)\b`,
    String.raw`\b(?:is|are|remains?) (?:currently |still )?(?:held|being (?:re-?measured|rebuilt|calibrated|checked))\b`,
    String.raw`\bwaits? on\b`,
    String.raw`\b(?:can ?not|can't) (?:settle|show|tell|say|confirm|determine|be (?:compared|answered|judged|settled))\b`,
    String.raw`\bnot comparable\b`,
    String.raw`\b(?:that|it|this)\b[^.]{0,30}?\b(?:requires?|needs?|depends? on)\b`,
    String.raw`\b(?:lookup|look-up|query|search|request)\b[^.]{0,30}?\b(?:failed|did not work|didn't work|matched no|returned no|returned nothing|found no|found nothing)\b`,
    String.raw`\bthere(?:'s| is| are) (?:currently )?no\b`,
    String.raw`\bno (?:data|card|information|published|reliable|estimate|verdict)\b`,
    String.raw`\b(?:data|data ?set|database|site|app|assistant|cards?)\b[^.]{0,60}?\b(?:(?:does|do) not|doesn't|don't) (?:have|hold|include|cover|publish|contain|provide|give|go)\b`,
    String.raw`\bit (?:does not|doesn't) (?:have|hold|include|cover|contain)\b`,
    String.raw`\b(?:data|data ?set|database|site|app|assistant|cards?)\b[^.]{0,40}?\b(?:has|have|holds?|contains?) no\b`,
    String.raw`\boutside (?:(?:the|my|this) )?(?:data|range|scope|coverage|seasons?|period|2018)\b`,
    String.raw`\boutside what\b`,
    String.raw`\b(?:data|data ?set|database|site|app|assistant|coverage|time[- ]range)\b[^.]{0,40}?\b(?:only|covers?|spans?|runs? from|stops? at|ends? (?:at|in|with))\b`,
    String.raw`\bonly (?:covers?|includes?|goes|spans)\b`,
  ].join('|'),
  'i',
)

/** An offer, a request or a pointer: it opens with one of these. */
const HELP =
  /^(?:(?:so|also|and|or|then|just|sure|okay|ok|great|certainly|of course|absolutely)[,!.]?\s+)*(?:i can\b|i'm\b|i am\b|i'd\b|i would\b|i'll\b|i will\b|you can\b|you could\b|you may\b|you might\b|you'll\b|you will\b|ask\b|try\b|please\b|tell me\b|let me know\b|if you\b|for example\b|for instance\b|eg\b|examples?\b|would you\b|here(?:'s| is| are)\b|hi\b|hello\b|hey\b|hope\b|happy to\b|glad\b|thanks?\b|thank you\b|you're welcome\b|feel free\b|open\b|go to\b|see\b|use\b|check\b|visit\b|choose\b|pick\b|share\b|give me\b|specify\b|include\b|to (?:answer|help|explore|find|get|see|do|check|look)\b|for (?:what|help|more|a definitive|the full)\b|what (?:i|you) can\b|how (?:to|i)\b|need\b|(?:sure|okay|ok|great|certainly|of course|absolutely)[!.]?$)/i

const ASKS = /^(?:who|what|which|when|where|how|why|do|does|did|can|could|would|will|is|are|was|were|should|shall|may|have|has|any|want|need|if|to|for|or|and|so|in|on|at)\b/i
const TAG = /,\s*(?:right|correct|yes|no|(?:is|was|did|does|has|had|would|could)(?:n't)? (?:it|he|she|they))\s*\?["'”)]*$/i
/** A quoted example request ("Who won in 2024?", "Show me the stops"), whatever sentence it sits in. */
const QUOTED_REQUEST = /["“]((?:who|what|which|when|where|how|why|show|tell|compare|navigate|take|list|find|did|was|is|can)\b[^"“”\n]{2,200})["”]/gi

/** Words a sentence about what a name or code refers to is made of. */
const LOOKUP_WORDS = new Set(
  'a an also alias and are as at be by called circuit code codes constructor data dataset driver entry for from full grand he her his id in is it its known listed match matches means name named names nickname of or prix race raced refers season seasons she short site stands team that the their these they this through to under uses with'.split(
    ' ',
  ),
)

const AFFIRM = /^(?:yes|yep|yeah|correct|that's (?:right|correct)|indeed|he did|she did|they did|it did|it was|he was)\b/i
/** Something that happened in a race or a season. */
const EVENTS =
  /\b(?:won|wins?|winner|winning|finished|finishing|pitted|stopped|retired|retirement|crashed|crash|dnf|qualified|pole|podium|victory|champion|overtook|overtaken|led|leader|beat|beaten|faster|slower|fastest|slowest|quickest|safety car|red flag|caution|penalt(?:y|ies)|undercut|overcut|dominated|rained|collided|disqualified)\b/gi
const EVENT_STEM: Record<string, string> = {
  won: 'won|win', win: 'won|win', wins: 'won|win', winner: 'won|win', winning: 'won|win', finished: 'finish', finishing: 'finish',
  pitted: 'pit|stop', stopped: 'pit|stop', retired: 'retire', retirement: 'retire', crashed: 'crash', leader: 'led|leader', led: 'led|leader',
  beat: 'beat', beaten: 'beat',
}

/** Right after a driver's name or "he": a thing that happened to them, whatever the sentence opens with. */
const DID = /^\s+(?:(?:also|then|actually|easily|comfortably|never|only|just|had|has)\s+)?(won|pitted|stopped|retired|crashed|finished|led|beat|qualified|overtook|dominated|collided|ran|used|chose|switched|started|stayed|took|changed|kept|drove|managed)\b/
/** Words before the name that make it the thing asked about: "which tyre Verstappen finished on". */
const ASIDE = /\b(?:whether|if|when|how|why|where|which|what|who)\b|\b(?:did|does|do|can|could|would)\s*$/

/** "once" counts only after something countable: "once that data is published" is not a figure. */
const NUMBER_WORD =
  /(?<=\b(?:pitted|stopped|boxed|won|scored|led) )once\b|\b(?:two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|twice|thrice|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth|half|dozen)\b|\b(?:one|single|double|triple|first|second)[- ](?=(?:pit[- ]?)?(?:stop|stopper|stint|lap|place|position|points?|win|tyre|tire)\b)(?:pit[- ]?)?[a-z]+/gi
const ORDINAL: Record<string, number> = { first: 1, second: 2, third: 3, fourth: 4, fifth: 5 }
const CARDINAL: Record<string, number> = { one: 1, single: 1, once: 1, two: 2, double: 2, twice: 2, three: 3, triple: 3, thrice: 3, four: 4, five: 5, six: 6 }

const BRACKET_CITE = /[[【][^\]】\n]{0,200}[\]】]/g
const ID_TOKEN = /\b[a-z][a-z0-9_]*(?:\.[a-z0-9_]+)+:[A-Za-z0-9_:.*-]*[A-Za-z0-9_*]/g
const RESULT_ID = /\bq[0-9a-f]{10}\b/g
const WEB_LINK = /\b(?:https?:\/\/|www\.)[^\s<>)\]"']+/gi
const APP_PATH = /(?<![\w/])\/[a-z][\w-]*(?:\/[\w-]+)*(?:\?[^\s<>)\]"']*)?/g
const flat = (s: string) => plainChars(s).replace(/[*_`]+/g, ' ').replace(/\s+/g, ' ').trim().toLowerCase()

/** The sentences of a source text, and the halves of "Not available yet: ..." ones. */
function sentencesOf(s: string): string[] {
  return s.split(/(?<=[.!?])\s+|\n/).flatMap((x) => [x.trim(), ...x.split(/:\s+/).map((p) => p.trim())])
}

interface Clause {
  text: string
  kind: ClauseKind
}

function kindOf(clause: string): ClauseKind {
  const t = clause.replace(/^[\s"'(>_-]+/, '').trim()
  if (/\?["'”)]*$/.test(t)) {
    // A claim with a question mark on the end is still a claim.
    if (TAG.test(t) || /^(?:did you know|guess what)\b/i.test(t)) return 'statement'
    return ASKS.test(t) || t.split(' ').length <= 4 ? 'question' : 'statement'
  }
  if (LIMIT.test(t)) return 'limit'
  if (AFFIRM.test(t)) return 'statement'
  return HELP.test(t) ? 'help' : 'statement'
}

/** The answer as clauses. A list under an offer or a refusal ("I can help with:") belongs to it. */
export function clausesOf(answer: string): Clause[] {
  const out: Clause[] = []
  let lead: ClauseKind | null = null
  const text = plainChars(answer)
    .replace(/```[a-z]*/gi, ' ')
    .replace(/\b(e\.g|i\.e|vs)\./gi, '$1')
  for (const raw of text.split('\n')) {
    let line = raw.trim()
    if (!line || /^[\s|:-]+$/.test(line)) continue
    // A heading names a section. A bold sentence is a sentence.
    const heading =
      (/^#{1,6}\s/.test(line) || /^(?:\d{1,2}[.)]\s*)?(?:\*\*|__)[^*_]{1,80}(?:\*\*|__)\s*:?$/.test(line)) &&
      line.split(/\s+/).length <= 9 &&
      !/\b(?:\w{3,}ed|ran|was|were|is|are|had|has|made|took|went|did|won|led|chose|kept)\b/i.test(line)
    const bullet = /^(?:[-*•>]\s+|\d{1,2}[.)]\s+|\|)/.test(line)
    line = line.replace(/^(?:#{1,6}\s+|[-*•>]\s+|\d{1,2}[.)]\s+)/, '').replace(/\*\*|__|`/g, '').trim()
    line = line.replace(QUOTED_REQUEST, (_, q: string) => {
      out.push({ text: q, kind: 'question' })
      return ' '
    })
    const inherited: ClauseKind | null = bullet ? lead : null
    const parts = line
      .split('|')
      .flatMap((cell) =>
        cell.split(/(?<=[.!?]["'”)]?)\s+|;\s+|:\s+|\s+-\s+|,?\s+(?=(?:but|however|although|though)\b)|,\s+(?=which\b)|,?\s+(?=(?:because|since|as)\s+(?:the|he|she|they|it|his|her|their)\b)/i),
      )
      .map((p) => p.trim())
      .filter((p) => /[\p{L}\p{N}]/u.test(p))
    for (const p of parts) {
      let kind = heading ? 'label' : kindOf(p)
      if (kind === 'statement' && inherited && !AFFIRM.test(p)) kind = inherited
      // A short fragment that ends its line with a colon introduces what follows.
      if (kind === 'statement' && /:$/.test(raw.trim()) && p.split(' ').length <= 5 && p === parts[parts.length - 1]) kind = 'label'
      out.push({ text: p, kind })
    }
    if (!bullet) {
      const last = out[out.length - 1]
      lead = /:\s*(?:\*\*)?$/.test(raw.trim()) && last && (last.kind === 'help' || last.kind === 'limit') ? last.kind : null
    }
  }
  return out
}

/** The facts an answer states that nothing backs. Empty means it states none. Only for a turn with no data. */
export function claimsWithoutData(answer: string, ctx: ClaimContext): Claim[] {
  const claims: Claim[] = []
  const add = (type: ClaimType, text: string) => {
    if (!claims.some((c) => c.type === type && c.text === text)) claims.push({ type, text })
  }
  const cards = ctx.cards ?? []
  const supportText = [...ctx.support, ...cards.map((c) => `${c.display ?? ''} ${c.unavailable_reason ?? ''}`)].join('\n')

  // Ids and links: they must exist.
  const known = new Set(cards.map((c) => c.id))
  if (!ctx.aboutAssistant) for (const m of answer.matchAll(ID_TOKEN)) if (!known.has(m[0]) && !supportText.includes(m[0])) add('citation', m[0])
  for (const m of answer.matchAll(RESULT_ID)) if (!supportText.includes(m[0])) add('citation', m[0])
  for (const m of answer.matchAll(WEB_LINK)) if (!supportText.includes(m[0])) add('link', m[0])

  let body = plainChars(answer).replace(BRACKET_CITE, ' ').replace(ID_TOKEN, ' ').replace(WEB_LINK, ' ').replace(APP_PATH, ' ')
  // A sentence a tool or the instructions give word for word is not the model's own claim.
  const quotable = ctx.quotable ?? []
  const verbatim = [PIT_SENTENCE, ...ctx.support, ...quotable].flatMap((x) => sentencesOf(plainChars(x))).sort((a, b) => b.length - a.length)
  for (const s of verbatim) {
    if (s.length >= 20) body = body.split(s).join(' ')
  }
  const lookupTerms = (ctx.listed ?? []).map(flat).filter((t) => t.length >= 2).sort((a, b) => b.length - a.length)
  /** "That is Sergio Perez, code PER": names a lookup returned and the words that join them. */
  const onlyLooksUp = (clause: string) => {
    if (!lookupTerms.length) return false
    let rest = ` ${flat(clause).replace(/[^\p{L}\p{N}_' -]+/gu, ' ')} `
    let found = false
    for (const t of lookupTerms) {
      const term = t.replace(/[^\p{L}\p{N}_' -]+/gu, ' ').trim()
      while (term && rest.includes(` ${term} `)) {
        rest = rest.replace(` ${term} `, ' ')
        found = true
      }
    }
    const words = rest.split(/\s+/).filter((w) => w && !/^(?:19|20)\d\d(?:-(?:19|20)\d\d)?$|^-$/.test(w))
    return words.every((w) => LOOKUP_WORDS.has(w)) && (found || words.length <= 4)
  }

  const support = flat(supportText)
  const question = flat(ctx.question)
  const keysOf = (t: string) => new Set(namesMentioned(t, ctx.entities).flatMap((m) => m.keys))
  const supportKeys = new Set([...keysOf(supportText), ...namesSupported(cards, ctx.entities)])
  const echoKeys = new Set([...keysOf(ctx.question), ...keysOf((ctx.listed ?? []).join(' . '))])
  const supportCompounds = new Set(compoundsIn(supportText).map((c) => c.compound))
  for (const c of cards) if (c.scope.compound) supportCompounds.add(c.scope.compound.toUpperCase())
  const questionCompounds = new Set(compoundsIn(ctx.question).map((c) => c.compound))
  const listedCompounds = new Set(compoundsIn((ctx.listed ?? []).join(', ')).map((c) => c.compound))
  const supportNumbers = [...extractAnswerNumbers(supportText).map((n) => n.value), ...stopCountsIn(supportText).map((c) => c.count)]
  const maxStops = Math.max(0, ...stopCountsIn(supportText).map((c) => c.count))

  for (const { text, kind } of clausesOf(body)) {
    if (onlyLooksUp(text)) continue
    const states = kind === 'statement'
    // The user's own words may be repeated back where nothing is being stated.
    const echo = !states
    const low = flat(text)
    const numberSources = [supportText, ...quotable]
    for (const n of findUngroundedNumbers(text, { texts: echo ? [...numberSources, ctx.question] : numberSources })) add('number', n.text)
    for (const m of low.matchAll(NUMBER_WORD)) {
      const word = m[0].trim()
      if (support.includes(word) || (echo && question.includes(word))) continue
      const [head] = word.split(/[- ]/)
      // "compare two drivers" in an offer is how the tool is used.
      if (kind === 'help' && /^(?:two|three) (?:drivers|races|seasons|teams)/.test(low.slice(m.index))) continue
      // "two stops" where a source says "2 stops", and "the second stop" of a source's two.
      if (head in CARDINAL && /stop/.test(support) && supportNumbers.includes(CARDINAL[head])) continue
      const after = low.slice(m.index + m[0].length - word.length)
      if (head in ORDINAL && ORDINAL[head] <= maxStops && /^[a-z]+[- ](?:pit[- ]?)?(?:stop|stint)/.test(after)) continue
      add('count_word', word)
    }
    for (const c of compoundsIn(text)) {
      if (ctx.aboutAssistant && (kind === 'help' || kind === 'question')) continue
      if (!supportCompounds.has(c.compound) && !listedCompounds.has(c.compound) && !(echo && questionCompounds.has(c.compound))) add('compound', c.text)
    }
    for (const n of namesMentioned(text, ctx.entities)) {
      // An example or clarifying question names drivers without saying anything about them.
      if (kind === 'question') continue
      if (!n.keys.some((k) => supportKeys.has(k) || (echo && echoKeys.has(k)))) add('name', n.text)
    }
    if (kind === 'help' || kind === 'limit') {
      const subjects = [...namesMentioned(text, ctx.entities).map((n) => ({ at: n.index, end: n.index + n.text.length })), ...[...text.matchAll(/\b(?:he|she|they)\b/gi)].map((m) => ({ at: m.index, end: m.index + m[0].length }))]
      for (const s of subjects) {
        const did = DID.exec(text.slice(s.end).toLowerCase())
        if (did && !ASIDE.test(text.slice(0, s.at).toLowerCase()) && !new RegExp(`\\b(?:${EVENT_STEM[did[1]] ?? did[1]})`).test(support)) add('event', did[1])
      }
    }
    if (!states) continue
    if (AFFIRM.test(low)) add('affirmation', text)
    // "Who won a race, who set the fastest lap" in a list of what can be asked is about no race.
    const general = ctx.aboutAssistant && !/\b(?:he|she|they|it was|19\d\d|20\d\d)\b/.test(low)
    for (const m of general ? [] : low.matchAll(EVENTS)) {
      const word = m[0]
      // "finished on the soft tyres" is about the tyre, which is checked above.
      if (/^finish/.test(word) && /^finish\w* (?:the race )?(?:on|with) /.test(low.slice(m.index))) continue
      if (new RegExp(`\\b(?:${EVENT_STEM[word] ?? word})`).test(support)) continue
      add('event', word)
    }
    if (ctx.strict) add('assertion', text)
  }
  return claims
}

/** A question about the assistant itself, or a greeting: its answer describes the product. */
export function isAboutTheAssistant(question: string, entities: readonly EntityRow[] | undefined): boolean {
  if (namesMentioned(question, entities).length || racesMentioned(question, entities).length || /\d/.test(question)) return false
  return /^\s*(?:hi|hello|hey|thanks|thank you|help)\b|\bwhat (?:can|do) you\b|\bwho are you\b|\bwhat are you\b|\bhow (?:do|can|should) (?:i|you)\b[^?]*\b(?:use|ask|you|assistant|this|work)\b|\bhow does (?:this|the assistant) work\b|\b(?:this|the) (?:assistant|tool|app|site)\b|\bwhat (?:data|seasons|questions)\b/i.test(
    question,
  )
}

/** The texts of earlier shown answers that carry evidence, oldest first. */
export function shownAnswers(turns: readonly HistoryTurn[]): string[] {
  return turns.filter((t) => t.evidence).map((t) => t.answer)
}
