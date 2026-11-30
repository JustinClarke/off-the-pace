// AX-10 loop: one question -> at most 4 tool calls, at most 5 model rounds, one repair turn.
//
//   1. page-card pre-load into the page-context block (0 tool calls for an on-screen number)
//   2. model round; tool calls go to the dispatcher; each result is fitted to its 1,200-token slot
//   3. calls beyond the 4th get {status:'error', reason:'tool_call_limit'} and the model is told to answer
//      from what it has; the 4th result carries the same note
//   4. the draft goes through checkAnswer + findUngroundedNumbers + findUngroundedNames + findUngroundedTyres, and, with
//      no data, claimsWithoutData; a failure sends ONE repair message (failed codes, missing wording, what is unsupported)
//   5. the release gate (support.ts): a final draft with anything ungrounded, or stating facts with no data, is dropped
//      and the result carries WITHHELD_ANSWER instead; none of the draft leaves this function. A draft that only fails a
//      wording rule is returned with the failures attached as notes: never silently passed.
//
// The Worker's ticket allows 5 model rounds in all (worker/src/config.ts MAX_ROUNDS), so the repair turn
// shares them: a question that used all 5 for tool calls and the answer cannot be repaired, and says so.
import type { Card } from '../cards/card.types'
import { PIT_SENTENCE, plainHeldReason } from '../cards/heldReason'
import { toCheckerCard } from '../cards/project'
import { checkAnswer, policy, type CheckReport, type FactCard } from '../honesty/checker'
import { queryResultToCheckerCard } from '../honesty/queryCard'
import { extractAnswerNumbers, findUngroundedNumbers, numberMatches, sourceNumbersOfCard, type UngroundedNumber } from '../grounding'
import { findUngroundedNames, raceNamedIn, type UngroundedName } from '../nameGrounding'
import type { EntityRow } from '../listValues'
import type { QueryResult } from '../queryBuilder/types'
import { findUngroundedTyres, type UngroundedTyre } from '../tyreGrounding'
import { BudgetMeter, HISTORY_TURNS, MAX_TOOL_CALLS, fitHistory, fitToolResult, formatBudgetLine, type BudgetLine, type HistoryTurn } from './budget'
import type { CardStore } from './cardStore'
import type { Dispatcher } from './dispatcher'
import { preloadPageCards, type OnScreenSpec, type PageContext } from './preload'
import {
  WITHHELD_ANSWER,
  claimsWithoutData,
  evidenceOfAnswer,
  followUpIsCovered,
  inventsSpecifics,
  isAboutTheAssistant,
  shownAnswers,
  type Claim,
  type Evidence,
  type WithholdReason,
} from './support'
import type { ChatMessage, ModelClient, ModelReply, ToolCall, ToolResult } from './types'

export const MAX_ROUNDS = 5

export interface LoopDeps {
  model: ModelClient
  dispatcher: Dispatcher
  store: CardStore
  /** The Worker's system prompt and tool schemas: used for the budget meter only (the Worker injects them). */
  system: string
  toolsJson: string
  /** Registry specs for the pre-load (spec.onScreen). */
  specs?: readonly OnScreenSpec[]
  /** Driver and team entities (assistant_entities rows). Present: names in the answer are grounded like numbers (nameGrounding.ts). Absent: the name check is off. */
  entities?: readonly EntityRow[]
  /** Swappable for tests. */
  check?: typeof checkAnswer
}

export interface AskOptions {
  page?: PageContext | null
  history?: HistoryTurn[]
}

export interface Note {
  kind: 'rule' | 'ungrounded' | 'loop'
  code: string
  detail: string
}

export interface ToolLogEntry {
  name: string
  arguments: unknown
  status: ToolResult['status']
  reason?: string
}

export interface AskResult {
  status: 'answered' | 'no_answer'
  /** What may be shown. When `withheld` is set this is WITHHELD_ANSWER: the model's text is nowhere in the result. */
  answer: string
  /** Why the model's answer was not released, or null when `answer` is it (or the round-limit message). */
  withheld: { reasons: WithholdReason[] } | null
  /** What `answer` was grounded against: the drawer checks and links the same set. Empty when withheld. */
  sources: AnswerGrounding
  toolsCalled: ToolLogEntry[]
  cardsCited: string[]
  onScreenIds: string[]
  /** Failures left on the returned answer (empty = it passed the checker and the grounding check). */
  notes: Note[]
  repaired: boolean
  repairSkipped: boolean
  /** When a repair turn ran: what the first draft failed on (the evidence the repair had something to fix). */
  firstDraft: { answer: string; failed: string[]; ungrounded: string[] } | null
  check: CheckReport
  ungrounded: UngroundedNumber[]
  /** Driver and team names no card supports (nameGrounding.ts). */
  ungroundedNames: UngroundedName[]
  /** Card kinds this question touched that are not published yet: the drawer explains each once. */
  heldKinds: string[]
  budget: BudgetLine
  budgetText: string
  rounds: number
  links: string[]
  chartIds: string[]
  /** The tool results whose numbers the model could quote (query_data, charts); the render-time grounding check uses the same set. */
  visibleResults: unknown[]
}

export interface AnswerGrounding {
  /** This question's cards: page pre-load and fetched. */
  cards: Card[]
  /** Cards behind earlier shown answers, when this one may rest on them. */
  priorCards: Card[]
  results: unknown[]
  /** The questions, then the earlier shown answers it may repeat. */
  texts: string[]
}

/** The history to send with the next question. A withheld answer adds nothing. */
export function nextHistory(history: readonly HistoryTurn[], question: string, r: AskResult): HistoryTurn[] {
  if (r.withheld) return [...history]
  const evidence = r.status === 'answered' ? evidenceOfAnswer(r.answer, [...r.sources.cards, ...r.sources.priorCards], r.sources.results) : undefined
  return [...history, { question, answer: r.answer, ...(evidence ? { evidence } : {}) }].slice(-HISTORY_TURNS)
}

const NO_ANSWER = 'I could not finish this question within the tool limit, so I have no answer to give from the data.'
export const LIMIT_NOTE = 'Tool-call limit reached (4). Do not call more tools: answer from what you have, or say you have no data.'
const RETRY_HINT = 'You may retry once with different arguments; otherwise say you have no data. Do not state a number you did not receive.'

function wireCalls(calls: ToolCall[]): unknown {
  return calls.map((c) => ({ id: c.id, type: 'function', function: { name: c.name, arguments: JSON.stringify(c.arguments ?? {}) } }))
}

function charsOf(messages: ChatMessage[], extra: number): number {
  return messages.reduce((a, m) => a + m.content.length + (m.tool_calls ? JSON.stringify(m.tool_calls).length : 0), extra)
}

/**
 * Two rules' descriptions are notes to developers (an unpublished figure, ticket wording). For those the model is
 * given the sentence to write instead; the checker's patterns are unchanged and a test holds the sentences to them.
 */
export function wordingHint(code: string, firedBy: readonly string[]): string | null {
  if (code === 'PIT_CALL_REPRODUCTION_RATE') return `Add this sentence word for word: "${PIT_SENTENCE}"`
  if (code !== 'HELD_CARD_WORDING') return null
  const sentences = new Set<string>()
  for (const f of firedBy) {
    const kind = /^card ([a-z0-9_.]+)[:\s]/i.exec(f)?.[1]
    if (kind) sentences.add(plainHeldReason(kind))
  }
  return `Say in plain words that the figure is not published: ${[...(sentences.size ? sentences : [plainHeldReason('')])].map((s) => `"${s}"`).join(' ')}`
}

/**
 * Said with a tool result, while the model can still call again: the cards it asked for are for another race than the
 * one the question names. Null unless the question names exactly one race and no scope of the call is that race.
 */
export function raceWarning(question: string, call: ToolCall, entities: readonly EntityRow[] | undefined): string | null {
  if (call.name !== 'get_fact_cards' || !entities?.length) return null
  const asked = raceNamedIn(question, entities)
  if (!asked) return null
  const scopes = (call.arguments as { scopes?: unknown } | null)?.scopes
  const ids = (Array.isArray(scopes) ? scopes : []).map((s) => (s as { race_id?: unknown } | null)?.race_id).filter((id): id is string => typeof id === 'string' && /^\d{4}_\d{1,2}$/.test(id))
  if (!ids.length || ids.includes(asked.code)) return null
  return `Wrong race: the question asks about the ${asked.code.slice(0, 4)} ${asked.label}, which is race_id ${asked.code}, not ${ids[0]}. Call again with race_id ${asked.code}.`
}

export function repairMessage(
  report: CheckReport,
  ungrounded: UngroundedNumber[],
  names: UngroundedName[] = [],
  tyres: UngroundedTyre[] = [],
  claims: Claim[] = [],
): string {
  const lines: string[] = [
    'Your draft did not pass the checks. Rewrite the answer once, fixing exactly these points. Do not call tools. The reader is a fan: do not mention these checks, their codes or card kinds in the answer.',
  ]
  for (const r of report.results) {
    if (r.verdict !== 'fail') continue
    const rule = policy.rules.find((x) => x.code === r.code)
    if (r.missing_wording.length) lines.push(`- ${r.code}: missing wording. ${wordingHint(r.code, r.fired_by) ?? rule?.required_wording.description ?? ''}`.trim())
    for (const h of r.forbidden_hits) lines.push(`- ${r.code}: remove "${h.text}". ${rule?.forbidden_claim.description ?? ''}`.trim())
  }
  if (ungrounded.length) {
    lines.push(`- Numbers with no source (no card id or query result): ${ungrounded.map((u) => u.text).join(', ')}. Remove them or replace them with a number from a card or result.`)
  }
  // A rewrite that fixes one rule must not drop another's wording.
  for (const r of report.results) {
    const hint = r.verdict === 'pass' ? wordingHint(r.code, r.fired_by) : null
    if (hint) lines.push(`- Keep in the rewrite what already passes. ${hint}`)
  }
  for (const n of names) {
    if (n.kind === 'race') {
      lines.push(`- ${n.text ? `Card ${n.text}: ` : ''}${n.note}. Fetch the cards for the race asked about (find its id with list_values), or say you have none for it.`)
      continue
    }
    lines.push(`- Name "${n.text}": ${n.note}. Name only the driver or team the cards give (${n.cardSays.join(', ')}); if the question asks about someone the cards do not cover, say so instead.`)
  }
  for (const t of tyres) lines.push(`- "${t.text}": ${t.note}. Give only the tyres and stop counts a card or result gives, or leave them out.`)
  if (claims.length) {
    const said = [...new Set(claims.filter((c) => c.type !== 'assertion').map((c) => `"${c.text.slice(0, 60)}"`))].slice(0, 12)
    lines.push(
      `- You looked up no data for this answer, so state no fact about any race, driver, tyre or result${said.length ? ` (remove ${said.join(', ')})` : ''}. Say you have no data for it here, or ask which race and driver is meant.`,
    )
  }
  return lines.join('\n')
}

export async function ask(question: string, deps: LoopDeps, opts: AskOptions = {}): Promise<AskResult> {
  const { model, dispatcher, store } = deps
  const check = deps.check ?? checkAnswer
  const meter = new BudgetMeter()
  meter.setStatic(deps.system, deps.toolsJson)

  const pre = preloadPageCards(store, opts.page, deps.specs ?? [])
  meter.setPageContext(pre.text)
  const hist = fitHistory(opts.history ?? [])
  meter.setHistory(hist.tokens)

  const messages: ChatMessage[] = []
  for (const t of hist.turns) {
    messages.push({ role: 'user', content: t.question }, { role: 'assistant', content: t.answer })
  }
  messages.push({ role: 'user', content: pre.text ? `${pre.text}\n\nQuestion: ${question}` : question })

  const link0 = dispatcher.session.links.length
  const chart0 = dispatcher.session.chartIds.length
  const toolsCalled: ToolLogEntry[] = []
  const visible: unknown[] = [] // tool results whose numbers the model may quote (query_data, charts)
  // What the tools said in words, for an answer with no data: page notes, reasons, and the names a lookup returned.
  const pageNotes: string[] = []
  const reasonTexts: string[] = []
  const listed: string[] = []
  let pageOrLink = false
  let toldHeld = false
  const heldKinds = new Set<string>()
  const staticChars = deps.system.length + deps.toolsJson.length
  let rounds = 0
  let calls = 0
  let draft: string | null = null
  let firstDraft: AskResult['firstDraft'] = null

  const modelRound = async (): Promise<ModelReply> => {
    const reply = await model.chat({ messages, round: rounds + 1 })
    rounds++
    meter.recordRound(reply.usage, charsOf(messages, staticChars), (reply.content ?? '') + JSON.stringify(reply.tool_calls))
    return reply
  }

  while (rounds < MAX_ROUNDS) {
    const reply = await modelRound()
    if (reply.tool_calls.length === 0) {
      draft = reply.content ?? ''
      break
    }
    messages.push({ role: 'assistant', content: reply.content ?? '', tool_calls: wireCalls(reply.tool_calls) })
    for (const call of reply.tool_calls) {
      let result: ToolResult
      if (calls >= MAX_TOOL_CALLS) {
        result = { status: 'error', reason: 'tool_call_limit', allowed: LIMIT_NOTE }
      } else {
        calls++
        result = await dispatcher.dispatch(call)
        if (result.status !== 'ok' && result.reason !== 'held') result = { ...result, retry_hint: RETRY_HINT }
        const wrong = raceWarning(question, call, deps.entities)
        if (wrong) result = { race_warning: wrong, ...result }
        if (calls === MAX_TOOL_CALLS) result = { ...result, tool_budget: LIMIT_NOTE }
      }
      for (const h of (result.held as { kind: string; held_reason?: string }[] | undefined) ?? []) {
        heldKinds.add(h.kind)
        toldHeld = true
        if (h.held_reason) reasonTexts.push(h.held_reason)
      }
      if (result.status === 'ok' && call.name === 'explain_page') {
        pageOrLink = true
        pageNotes.push(`${String(result.title ?? '')}\n${String(result.summary ?? '')}`)
      }
      if (result.status === 'ok' && call.name === 'navigate') pageOrLink = true
      if (result.status === 'ok' && call.name === 'list_values') {
        for (const row of (result.rows as { code?: string; display?: string; aliases_matched?: string[] }[] | undefined) ?? []) {
          listed.push(...[row.code, row.display, row.display?.replace(/\s*\([^)]*\)\s*$/, ''), ...(row.aliases_matched ?? [])].filter((x): x is string => !!x))
        }
      }
      const fitted = fitToolResult(result)
      meter.addToolResult(fitted)
      toolsCalled.push({ name: call.name, arguments: call.arguments, status: result.status, ...(result.reason ? { reason: String(result.reason) } : {}) })
      if (result.status === 'ok' && ['query_data', 'compare_lap_times', 'make_chart'].includes(call.name)) visible.push(fitted.result)
      messages.push({ role: 'tool', content: fitted.text, tool_call_id: call.id })
    }
  }

  const session = dispatcher.session
  const prior: Evidence = { cards: hist.turns.flatMap((t) => t.evidence?.cards ?? []), results: hist.turns.flatMap((t) => t.evidence?.results ?? []) }
  const priorAnswers = shownAnswers(hist.turns)
  const priorCovered = followUpIsCovered(question, prior, priorAnswers, deps.entities)
  const questions = [question, ...hist.turns.map((t) => t.question)]
  const evaluate = (answer: string) => {
    const cardMap = new Map<string, Card>()
    for (const c of pre.cards) cardMap.set(c.id, c)
    for (const c of session.cards.values()) cardMap.set(c.id, c)
    const cards = [...cardMap.values()]
    const fresh = cards.some((c) => c.status !== 'held') || visible.length > 0 || session.queryResults.length > 0
    // Earlier answers back this one when it fetched its own data (a comparison) or stays on what they covered.
    const usePrior = fresh || priorCovered
    const priorCards = usePrior ? [...new Map(prior.cards.filter((c) => !cardMap.has(c.id)).map((c) => [c.id, c])).values()] : []
    const answers = usePrior ? priorAnswers : []
    const results = usePrior ? [...new Set([...visible, ...prior.results])] : visible
    const texts = [...questions, ...answers]
    const ungrounded = findUngroundedNumbers(answer, { cards, results, texts })
    const ungroundedNames = findUngroundedNames(answer, { cards, priorCards, results, texts: questions, entities: deps.entities })
    const aboutAssistant = isAboutTheAssistant(question, deps.entities)
    // Describing what can be asked names tyres without claiming anything; claimsWithoutData reads those sentences.
    const ungroundedTyres =
      aboutAssistant && !fresh
        ? []
        : findUngroundedTyres(answer, { cards: [...cards, ...priorCards], results, texts: [...answers, ...pageNotes, listed.join(', ')], question })
    const claims = fresh
      ? []
      : claimsWithoutData(answer, {
          question,
          entities: deps.entities,
          support: [...answers, ...pageNotes],
          quotable: [...reasonTexts, ...cards.map((c) => plainHeldReason(c.kind, c.held_reason ?? ''))],
          cards: [...cards, ...priorCards],
          listed,
          // Backed by something short of data: an earlier answer, page notes, a link, or a tool saying a figure is held.
          strict: !priorCovered && !pageOrLink && !toldHeld && !cards.length && !aboutAssistant,
          aboutAssistant,
        })
    const checkerCards: FactCard[] = cards.map(toCheckerCard)
    // An earlier turn's card this answer takes a number from brings its rules with it.
    const own = findUngroundedNumbers(answer, { cards, results: visible, texts: questions })
    for (const c of priorCards) {
      const numbers = sourceNumbersOfCard(c)
      if (own.some((u) => extractAnswerNumbers(u.text).some((a) => numbers.some((n) => numberMatches(a, n))))) checkerCards.push(toCheckerCard(c))
    }
    // Held kinds the model was only told about still bring their held-card rules (dispatcher.heldOnly).
    for (const c of session.heldOnly.values()) if (!cardMap.has(c.id)) checkerCards.push(toCheckerCard(c))
    for (const r of session.queryResults) checkerCards.push(queryResultToCheckerCard(r as QueryResult))
    const report = check({ question, answer, cards: checkerCards })
    const reasons: WithholdReason[] = []
    if (!answer.trim()) reasons.push('empty')
    if (ungrounded.length) reasons.push('ungrounded_number')
    if (ungroundedNames.some((n) => n.kind === 'name')) reasons.push('ungrounded_name')
    if (ungroundedNames.some((n) => n.kind === 'race')) reasons.push('wrong_race')
    if (ungroundedTyres.length) reasons.push('ungrounded_tyres')
    if (claims.length) reasons.push('claims_without_data')
    if (!fresh && report.results.some((r) => r.verdict === 'fail' && r.forbidden_hits.length)) reasons.push('forbidden_without_data')
    // A product description's example figures are not a lookup the model skipped.
    const invented = !aboutAssistant && (ungrounded.length + ungroundedNames.length + ungroundedTyres.length > 0 || inventsSpecifics(claims, question, deps.entities))
    return {
      report,
      ungrounded,
      ungroundedNames,
      ungroundedTyres,
      claims,
      reasons,
      invented,
      noData: !fresh && !priorCovered,
      cards,
      grounding: { cards, priorCards, results, texts } satisfies AnswerGrounding,
    }
  }
  type Evaluation = ReturnType<typeof evaluate>
  const notesOf = (ev: Evaluation): Note[] => [
    ...ev.report.results
      .filter((r) => r.verdict === 'fail')
      .map((r) => ({
        kind: 'rule' as const,
        code: r.code,
        detail: [r.missing_wording.length ? `missing wording (${r.missing_wording.length})` : '', ...r.forbidden_hits.map((h) => `forbidden "${h.text}"`)].filter(Boolean).join('; '),
      })),
  ]

  const finish = (answer: string, status: AskResult['status'], notes: Note[], ev: Evaluation, repaired: boolean, repairSkipped: boolean): AskResult => {
    const budget = meter.line()
    return {
      status,
      answer,
      withheld: null,
      sources: ev.grounding,
      toolsCalled,
      cardsCited: ev.cards.map((c) => c.id).filter((id) => answer.includes(id)),
      onScreenIds: pre.ids,
      notes,
      repaired,
      repairSkipped,
      firstDraft,
      check: ev.report,
      ungrounded: ev.ungrounded,
      ungroundedNames: ev.ungroundedNames,
      heldKinds: [...new Set([...heldKinds, ...ev.cards.filter((c) => c.status === 'held').map((c) => c.kind)])],
      budget,
      budgetText: formatBudgetLine(budget),
      rounds: budget.rounds,
      links: session.links.slice(link0),
      chartIds: session.chartIds.slice(chart0),
      visibleResults: visible,
    }
  }

  /** The gate: the draft as it is, or the plain message with nothing of the draft beside it. */
  const release = (answer: string, loopNotes: Note[], ev: Evaluation, repaired: boolean, repairSkipped: boolean, extra: WithholdReason[] = []): AskResult => {
    const reasons = [...ev.reasons, ...extra]
    if (!reasons.length) return finish(answer, 'answered', [...notesOf(ev), ...loopNotes], ev, repaired, repairSkipped)
    const blank: Evaluation = {
      ...ev,
      report: check({ question, answer: WITHHELD_ANSWER, cards: [] }),
      ungrounded: [],
      ungroundedNames: [],
      cards: [],
      grounding: { cards: [], priorCards: [], results: [], texts: [] },
    }
    const note: Note = { kind: 'loop', code: 'WITHHELD', detail: reasons.join(', ') }
    return {
      ...finish(WITHHELD_ANSWER, 'no_answer', [note, ...loopNotes], blank, repaired, repairSkipped),
      withheld: { reasons },
      onScreenIds: [],
      firstDraft: firstDraft && { answer: '', failed: firstDraft.failed, ungrounded: [] },
      heldKinds: [],
      links: [],
      chartIds: [],
      visibleResults: [],
    }
  }

  if (draft === null) {
    const ev = evaluate(NO_ANSWER)
    return finish(NO_ANSWER, 'no_answer', [{ kind: 'loop', code: 'ROUND_LIMIT', detail: `the model kept asking for tools through round ${MAX_ROUNDS}` }], ev, false, false)
  }

  const first = evaluate(draft)
  if (first.report.ok && first.reasons.length === 0) return finish(draft, 'answered', [], first, false, false)

  // One repair turn, if the ticket has a round left.
  if (rounds >= MAX_ROUNDS) {
    return release(draft, [{ kind: 'loop', code: 'REPAIR_SKIPPED', detail: 'all 5 rounds were used before the answer' }], first, false, true)
  }
  firstDraft = {
    answer: draft,
    failed: first.report.failed,
    ungrounded: [...first.ungrounded, ...first.ungroundedNames, ...first.ungroundedTyres, ...first.claims.filter((c) => c.type !== 'assertion')].map((u) => u.text),
  }
  messages.push(
    { role: 'assistant', content: draft },
    { role: 'user', content: repairMessage(first.report, first.ungrounded, first.ungroundedNames, first.ungroundedTyres, first.claims) },
  )
  const second = await modelRound()
  if (second.tool_calls.length > 0 || !second.content) {
    return release(draft, [{ kind: 'loop', code: 'REPAIR_FAILED', detail: 'the repair turn returned no answer text' }], first, true, false)
  }
  draft = second.content
  const ev = evaluate(draft)
  // Invented facts with no lookup at all: a rewrite that backs off to "no data" would be untrue too.
  const retreat = toolsCalled.length === 0 && first.invented && first.noData && ev.noData
  return release(draft, [], ev, true, false, retreat ? ['invented_without_lookup'] : [])
}
