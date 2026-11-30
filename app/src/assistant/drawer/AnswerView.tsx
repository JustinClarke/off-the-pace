// AX-14: renders a checked answer. Render-time grounding (design 2.8): every number in the text is looked up in the
// cards and query results of THIS question (findUngroundedNumbers, the AX-10 function). A match becomes a NumberChip
// whose source panel links to the card's page; a miss is struck through and explained. A held card never backs a
// chip and is never listed as a source: what is not published is said once, in plain words. A value that does not
// exist is a dash with its reason, never 0. Everything the checker flagged is shown, once, in one notice.
// The wording is cardWords.ts (no ids or rule codes reach the reader); the layout is answerText.ts.
import { useId, useMemo, useState, type ReactNode } from 'react'
import type { Card } from '../cards/card.types'
import { ChartCard } from './chartsLazy'
import type { Note } from '../core/loop'
import { Link } from 'react-router-dom'
import { explainPage, shippedPaths } from '../../nav/assistantTools'
import { cardLink } from '../../nav/routeParams'
import { findUngroundedNames, type UngroundedName } from '../nameGrounding'
import type { EntityRow } from '../listValues'
import { collectSourceNumbers, extractAnswerNumbers, findUngroundedNumbers, numberMatches, sourceNumbersOfCard, type AnswerNumber } from '../grounding'
import NumberChip, { markOf, MarkSign, type ChipSource } from './NumberChip'
import { toBlocks, type Block, type Segment } from './answerText'
import {
  ESTIMATE_NOTE,
  RESULT_NOTE,
  cardTitle,
  cardValue,
  flagsOf,
  heldLines,
  labelWord,
  sampleWords,
  unavailableWords,
  type Mark,
} from './cardWords'

export interface AnswerSources {
  cards: readonly Card[]
  /** Cards behind earlier shown answers (AnswerGrounding.priorCards): they back numbers and names, nothing else. */
  priorCards?: readonly Card[]
  results: readonly unknown[]
  texts: readonly string[]
  /** Driver, team and race rows: for the name and race checks, and for naming sources. Absent: not checked, codes shown. */
  entities?: readonly EntityRow[]
}

interface Props {
  answer: string
  sources: AnswerSources
  notes?: readonly Note[]
  chartIds?: readonly string[]
  /** URLs the navigate tool returned this question (AskResult.links). Only shipped routes become buttons. */
  links?: readonly string[]
  repairSkipped?: boolean
  /** Card kinds this question touched that are not published (AskResult.heldKinds). */
  heldKinds?: readonly string[]
  /** Open the Sources list initially (it starts closed). */
  sourcesOpen?: boolean
  /** Close the drawer when a link is followed (phone width). */
  onNavigate?(): void
}

type Piece =
  | { kind: 'text'; text: string }
  | { kind: 'struck'; text: string; name?: string }
  | { kind: 'chip'; key: string; text: string; tail: string; source: ChipSource; otherRace: boolean }

/** How cautious a mark is: when several cards hold the same number, the most cautious one labels it. */
const CAUTION: Record<Mark, number> = { estimate: 0, calculated: 1, measured: 2, unavailable: 3 }

const publishable = (c: Card) => c.status !== 'held' && c.value !== null

const backingCards = (sources: AnswerSources): readonly Card[] => (sources.priorCards?.length ? [...sources.cards, ...sources.priorCards] : sources.cards)

function sourceFor(n: AnswerNumber, answer: string, sources: AnswerSources, otherRaces: ReadonlySet<string>): ChipSource | null {
  const abs: AnswerNumber = { ...n, value: Math.abs(n.value) }
  // A held or empty card backs no chip: nothing about it is a published figure.
  const matching = backingCards(sources).filter((c) => publishable(c) && sourceNumbersOfCard(c).some((s) => numberMatches(abs, s)))
  if (matching.length) {
    const lineEnd = answer.indexOf('\n', n.index)
    const rest = answer.slice(n.index, lineEnd < 0 ? answer.length : lineEnd)
    const at = (c: Card) => {
      const i = rest.indexOf(c.id)
      return i < 0 ? Number.POSITIVE_INFINITY : i
    }
    const rank = (c: Card) => [at(c), answer.includes(c.id) ? 0 : 1, otherRaces.has(c.scope.race_id ?? '') ? 1 : 0, CAUTION[labelWord(c)]]
    const best = [...matching].sort((a, b) => {
      const x = rank(a)
      const y = rank(b)
      for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return x[i] < y[i] ? -1 : 1
      return 0
    })[0]
    return { kind: 'card', card: best, href: cardLink(best) }
  }
  if (collectSourceNumbers({ results: sources.results }).some((s) => numberMatches(abs, s))) return { kind: 'result' }
  return null // a number the question, an interval level or a reason text grounds: plain text
}

/** The unit written against a number, kept on its line: "%", " s", "-lap", " laps". */
const TAIL = /^(?:[ \u00a0\u202f]?(?:%|(?:s|ms|km\/h)(?![\p{L}\p{N}]))|[-\u2010\u2011]\p{L}+|[ \u00a0\u202f](?:laps?|stops?|points?|seconds?|pts)(?![\p{L}\p{N}]))/u

export function pieces(answer: string, sources: AnswerSources): { parts: Piece[]; ungrounded: string[]; names: UngroundedName[] } {
  const bad = findUngroundedNumbers(answer, { cards: backingCards(sources), results: sources.results, texts: sources.texts })
  const names = findUngroundedNames(answer, { cards: sources.cards, priorCards: sources.priorCards, results: sources.results, texts: sources.texts, entities: sources.entities })
  const otherRaces = new Set(names.filter((n) => n.kind === 'race').map((n) => n.cardSays[0]))
  const badAt = new Set(bad.map((b) => b.index))
  const parts: Piece[] = []
  let at = 0
  // Numbers and flagged names, in text order. A name never overlaps a number (names have no digits). A race flag
  // points at a card id, which is not shown: it is said in the notice and marks the numbers from that race.
  const items = [
    ...extractAnswerNumbers(answer).map((n) => ({ n, name: null as UngroundedName | null })),
    ...names
      .filter((n) => n.kind === 'name')
      .map((name) => ({ n: { text: name.text, value: 0, decimals: 0, percent: false, index: name.index } as AnswerNumber, name })),
  ].sort((a, b) => a.n.index - b.n.index)
  for (const { n, name } of items) {
    if (n.index < at) continue
    if (n.index > at) parts.push({ kind: 'text', text: answer.slice(at, n.index) })
    // "laps 17, 37": the number's comma belongs to the sentence, not to the chip or the strike. Render only.
    const shown = name ? n.text : n.text.replace(/,+(?=%?$)/, '')
    at = n.index + shown.length
    if (name) {
      parts.push({ kind: 'struck', text: n.text, name: name.note })
      continue
    }
    // AX-14 ruling 3: a leading minus (- or U+2212) belongs to the chip. Render only: matching still uses the bare number.
    let sign = ''
    const last = parts[parts.length - 1]
    if (last && last.kind === 'text' && !(parts.length > 1 && last.text.length === 1) && /(^|[^A-Za-z0-9)\].])[-−]$/.test(last.text)) {
      sign = last.text.slice(-1)
      last.text = last.text.slice(0, -1)
      if (last.text === '') parts.pop()
    }
    if (badAt.has(n.index)) {
      parts.push({ kind: 'struck', text: sign + shown })
      continue
    }
    const src = sourceFor(n, answer, sources, otherRaces)
    if (!src) {
      parts.push({ kind: 'text', text: sign + shown })
      continue
    }
    const tail = TAIL.exec(answer.slice(at))?.[0] ?? ''
    at += tail.length
    const otherRace = src.kind === 'card' && otherRaces.has(src.card.scope.race_id ?? '')
    parts.push({ kind: 'chip', key: `${n.index}`, text: sign + shown, tail, source: src, otherRace })
  }
  if (at < answer.length) parts.push({ kind: 'text', text: answer.slice(at) })
  return { parts, ungrounded: bad.map((b) => b.text.replace(/,+(?=%?$)/, '')), names }
}

function fmt(v: number | null): string {
  return v === null ? '-' : String(Math.round(v * 1000) / 1000)
}

const LINK = 'inline-flex min-h-11 items-center font-medium text-accent underline-offset-4 hover:underline focus-visible:outline focus-visible:outline-2'

/** Where one number comes from. */
function SourcePanel({ part, entities, onNavigate }: { part: Extract<Piece, { kind: 'chip' }>; entities?: readonly EntityRow[]; onNavigate?(): void }) {
  const { source } = part
  const card = source.kind === 'card' ? source.card : null
  const iv = card?.interval && card.interval.kind !== 'none' && card.interval.low !== null && card.interval.high !== null ? card.interval : null
  const approx = iv?.kind === 'ci_order_stat_median'
  const title = card ? cardTitle(card, entities) : null
  const mark = markOf(source)
  return (
    <div
      role="group"
      aria-label={`Source of ${part.text}${part.tail}`}
      className="my-2 rounded-xl border border-border bg-[rgb(var(--color-bg))] px-3 py-2 text-[13px] leading-relaxed"
      data-testid="chip-details"
    >
      {card && title ? (
        <>
          <p className="font-semibold">{title.subject}</p>
          <p>
            {title.what}: {cardValue(card, entities)}
          </p>
          {iv ? (
            <p>
              {approx ? 'Approximate range' : iv.level !== null ? `${Math.round(iv.level * 100)}% range` : 'Range'}: {fmt(iv.low)} to {fmt(iv.high)}
            </p>
          ) : null}
          <p className="text-muted">
            <span className="capitalize">{mark}</span>
            {sampleWords(card) ? ` · ${sampleWords(card)}` : ''}
          </p>
          {mark === 'estimate' ? <p className="text-muted">{ESTIMATE_NOTE}</p> : null}
          {part.otherRace ? <p className="text-amber-800 dark:text-amber-300">This is from a different race than the one you asked about.</p> : null}
          {source.kind === 'card' && source.href ? (
            <Link to={source.href} onClick={onNavigate} className={LINK}>
              Open the page that explains it
            </Link>
          ) : null}
        </>
      ) : (
        <p className="text-muted">{RESULT_NOTE}</p>
      )}
    </div>
  )
}

/** The cards an answer actually uses: those backing a number, then those whose id appears in the text. Only published values. */
export function usedCards(parts: readonly Piece[], answer: string, cards: readonly Card[]): Card[] {
  const out: Card[] = []
  for (const p of parts) if (p.kind === 'chip' && p.source.kind === 'card' && !out.includes(p.source.card)) out.push(p.source.card)
  for (const c of cards) if (publishable(c) && !out.includes(c) && answer.includes(c.id)) out.push(c)
  return out
}

function SourcesList({ cards, entities, defaultOpen, onNavigate }: { cards: readonly Card[]; entities?: readonly EntityRow[]; defaultOpen: boolean; onNavigate?(): void }) {
  return (
    <details open={defaultOpen} className="group rounded-xl border border-border text-[13px]" data-testid="sources">
      <summary className="flex min-h-11 cursor-pointer items-center gap-2 rounded-xl px-3 font-medium text-muted hover:text-[rgb(var(--color-text))] focus-visible:outline focus-visible:outline-2">
        Sources ({cards.length})
      </summary>
      <ul className="divide-y divide-[rgb(var(--color-border))] border-t border-border">
        {cards.map((c) => {
          const href = cardLink(c)
          const t = cardTitle(c, entities)
          const sample = sampleWords(c)
          return (
            <li key={c.id} className="space-y-0.5 px-3 py-2" data-testid="source-row">
              <p className="font-semibold">{t.subject}</p>
              <p className="break-words">
                {t.what}: {cardValue(c, entities)}
              </p>
              <p className="text-muted">
                <span className="capitalize">{labelWord(c)}</span>
                {sample ? ` · ${sample}` : ''}
              </p>
              {href ? (
                <Link to={href} onClick={onNavigate} className={LINK} aria-label={`Open page: ${t.what}, ${t.subject}`}>
                  Open page
                </Link>
              ) : null}
            </li>
          )
        })}
      </ul>
    </details>
  )
}

export interface PageLink {
  url: string
  title: string
}

/** navigate results to "Go to page" buttons: only a URL whose path is a shipped route; the label is that page's title. */
export function pageLinksOf(links: readonly string[]): PageLink[] {
  const out: PageLink[] = []
  for (const url of links) {
    if (!url.startsWith('/') || url.startsWith('//')) continue
    const path = url.split(/[?#]/)[0]
    if (!shippedPaths.includes(path) || out.some((l) => l.url === url)) continue
    const e = explainPage(path)
    out.push({ url, title: e.ok ? e.title : path })
  }
  return out
}

const MARK_LEGEND: Record<Mark, string> = { measured: 'measured', calculated: 'calculated', estimate: 'estimate', unavailable: 'unavailable' }
const UNAVAILABLE_SHOWN = 3

export default function AnswerView({ answer, sources, notes = [], chartIds = [], links = [], repairSkipped, heldKinds = [], sourcesOpen = false, onNavigate }: Props) {
  const pageLinks = useMemo(() => pageLinksOf(links), [links])
  const { parts, ungrounded, names } = useMemo(() => pieces(answer, sources), [answer, sources])
  const blocks = useMemo(() => toBlocks(answer, parts), [answer, parts])
  const [active, setActive] = useState<string | null>(null)
  const noticeId = useId()
  const entities = sources.entities

  const used = useMemo(() => usedCards(parts, answer, backingCards(sources)), [parts, answer, sources])
  const nothingFetched = sources.cards.length === 0 && sources.results.length === 0
  const flags = flagsOf({ numbers: ungrounded, names, notes, repairSkipped, nothingFetched, entities })
  const held = heldLines([...new Set([...heldKinds, ...sources.cards.filter((c) => c.status === 'held').map((c) => c.kind)])])
  const unavailable = [
    ...new Set(
      sources.cards
        .filter((c) => c.status !== 'held' && (c.label === 'unavailable' || c.value === null))
        .map((c) => {
          const t = cardTitle(c, entities)
          return `${t.subject}. ${t.what}: — (${unavailableWords(c.unavailable_reason)})`
        }),
    ),
  ]
  const marks = (['measured', 'calculated', 'estimate'] as const).filter((m) => parts.some((p) => p.kind === 'chip' && markOf(p.source) === m))

  const segment = (s: Segment, i: number): ReactNode => {
    const p = parts[s.part]
    let node: ReactNode
    if (p.kind === 'text') node = s.text
    else if (p.kind === 'struck') {
      node = (
        <del
          className="text-amber-800 decoration-2 dark:text-amber-300"
          aria-describedby={noticeId}
          data-testid={p.name ? 'struck-name' : 'struck-number'}
        >
          {p.text}
        </del>
      )
    } else {
      node = (
        <NumberChip
          text={p.text}
          tail={p.tail}
          source={p.source}
          otherRace={p.otherRace}
          active={active === p.key}
          onToggle={() => setActive((k) => (k === p.key ? null : p.key))}
        />
      )
    }
    return s.bold ? (
      <strong key={i} className="font-semibold">
        {node}
      </strong>
    ) : (
      <span key={i}>{node}</span>
    )
  }

  const line = (l: Segment[]) => l.map(segment)

  const block = (b: Block, i: number) => {
    const open = active ? parts.find((p) => p.kind === 'chip' && p.key === active && b.lines.some((l) => l.some((s) => parts[s.part] === p))) : undefined
    let body: ReactNode
    if (b.type === 'ul' || b.type === 'ol') {
      const List = b.type
      body = (
        <List className={`space-y-1 pl-5 ${b.type === 'ul' ? 'list-disc' : 'list-decimal'}`} {...(b.type === 'ol' ? { start: b.start } : {})}>
          {b.lines.map((l, j) => (
            <li key={j}>{line(l)}</li>
          ))}
        </List>
      )
    } else {
      body = (
        <p className={b.type === 'h' ? 'font-semibold' : undefined}>
          {b.lines.map((l, j) => (
            <span key={j}>
              {j > 0 ? <br /> : null}
              {line(l)}
            </span>
          ))}
        </p>
      )
    }
    return (
      <div key={i}>
        {body}
        {open && open.kind === 'chip' ? <SourcePanel part={open} entities={entities} onNavigate={onNavigate} /> : null}
      </div>
    )
  }

  return (
    <div className="space-y-3">
      <div className="space-y-3 break-words text-[15px] leading-7" data-testid="answer-text">
        {blocks.map(block)}
      </div>

      {marks.length > 0 ? (
        <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted" data-testid="mark-legend">
          {marks.map((m) => (
            <span key={m} className="inline-flex items-baseline gap-1">
              <MarkSign mark={m} />
              {m === 'measured' ? MARK_LEGEND[m] : `= ${MARK_LEGEND[m]}`}
            </span>
          ))}
          <span>Tap a number to see its source.</span>
        </p>
      ) : null}

      {flags.length > 0 ? (
        <section role="note" id={noticeId} aria-label="Answer check" className="rounded-xl border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-[13px] leading-relaxed text-amber-900 dark:text-amber-200" data-testid="checker-notice">
          <p className="font-semibold">Our checker flagged this answer</p>
          <ul className="mt-1 list-disc space-y-1 pl-4">
            {flags.map((f) => (
              <li key={f.text} data-testid={`flag-${f.key}`}>
                {f.text}
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {held.length > 0 ? (
        <section aria-label="Not published yet" className="rounded-xl border border-border px-3 py-2 text-[13px] leading-relaxed" data-testid="held-note">
          <p className="font-semibold">Not published yet</p>
          {held.map((h) => (
            <p key={h.what} className="mt-1">
              {h.what}. <span className="text-muted">{h.why}</span>
            </p>
          ))}
        </section>
      ) : null}

      {unavailable.length > 0 ? (
        <section aria-label="No value" className="rounded-xl border border-border px-3 py-2 text-[13px] leading-relaxed" data-testid="unavailable-note">
          <p className="font-semibold">No value</p>
          {unavailable.slice(0, UNAVAILABLE_SHOWN).map((u) => (
            <p key={u} className="mt-1" data-testid="unusable-card">
              {u}
            </p>
          ))}
          {unavailable.length > UNAVAILABLE_SHOWN ? <p className="mt-1 text-muted">And {unavailable.length - UNAVAILABLE_SHOWN} more with no value.</p> : null}
        </section>
      ) : null}

      {chartIds.map((id) => (
        <ChartCard key={id} chartId={id} />
      ))}

      {pageLinks.length > 0 ? (
        <div className="flex flex-wrap gap-2">
          {pageLinks.map((l) => (
            <Link
              key={l.url}
              to={l.url}
              onClick={onNavigate}
              data-testid="go-to-page"
              className="inline-flex min-h-11 items-center rounded-full border border-border px-4 text-sm font-medium text-accent hover:underline focus-visible:outline focus-visible:outline-2"
            >
              Go to page: {l.title}
            </Link>
          ))}
        </div>
      ) : null}

      {used.length > 0 ? <SourcesList cards={used} entities={entities} defaultOpen={sourcesOpen} onNavigate={onNavigate} /> : null}
    </div>
  )
}
