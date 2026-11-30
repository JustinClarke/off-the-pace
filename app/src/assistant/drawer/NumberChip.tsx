// AX-14: one number in an answer that a card or a query result backs. It reads as part of the sentence: a plain
// inline span (not a box), so it wraps with the text and keeps its unit, with a small mark saying what kind of number
// it is: a dot for measured, "calc." or "est." otherwise. Estimates are also hatched. Tap, click, Enter or Space
// opens the source panel the AnswerView renders under the paragraph; the panel holds the link to the page that
// explains the number (the card's page.route and params through routeParams: the model never writes a URL).
import type { KeyboardEvent } from 'react'
import type { Card } from '../cards/card.types'
import { labelWord, type Mark } from './cardWords'

export type ChipSource = { kind: 'card'; card: Card; href: string | null } | { kind: 'result' }

const HATCH = 'repeating-linear-gradient(135deg, rgba(14,165,233,0.16) 0 4px, transparent 4px 8px)'

export function markOf(source: ChipSource): Mark {
  return source.kind === 'result' ? 'calculated' : labelWord(source.card)
}

/** The small mark after a number. Shape or word, never colour alone. */
export function MarkSign({ mark }: { mark: Mark }) {
  if (mark === 'measured') return <span aria-hidden="true" className="ml-0.5 inline-block h-1.5 w-1.5 rounded-full bg-emerald-600 align-super dark:bg-emerald-400" />
  return (
    <span
      aria-hidden="true"
      className={`ml-0.5 align-super text-[10px] font-medium leading-none ${mark === 'estimate' ? 'text-sky-700 dark:text-sky-300' : 'text-muted'}`}
    >
      {mark === 'estimate' ? 'est.' : 'calc.'}
    </span>
  )
}

interface Props {
  text: string
  /** The unit written straight after the number ("%", " s", "-lap"): kept on the same line. */
  tail?: string
  source: ChipSource
  /** The card is for a different race than the question asked about. */
  otherRace?: boolean
  active: boolean
  onToggle(): void
}

export default function NumberChip({ text, tail = '', source, otherRace, active, onToggle }: Props) {
  const mark = markOf(source)
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key !== 'Enter' && e.key !== ' ') return
    e.preventDefault()
    onToggle()
  }
  return (
    <span
      role="button"
      tabIndex={0}
      data-testid="number-chip"
      data-mark={mark}
      aria-expanded={active}
      aria-label={`${text}${tail}, ${mark}${otherRace ? ', from a different race' : ''}. Show source`}
      onClick={onToggle}
      onKeyDown={onKeyDown}
      style={mark === 'estimate' ? { backgroundImage: HATCH } : undefined}
      className={`cursor-pointer whitespace-nowrap rounded-sm px-px focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 ${active ? 'bg-[rgb(var(--color-text)/0.1)]' : 'hover:bg-[rgb(var(--color-text)/0.07)]'}`}
    >
      <span className={`font-semibold tabular-nums underline decoration-dotted decoration-1 underline-offset-4 ${otherRace ? 'decoration-amber-600 dark:decoration-amber-400' : 'decoration-[rgb(var(--color-text-muted))]'}`}>
        {text}
      </span>
      {tail}
      <MarkSign mark={mark} />
      {otherRace ? <span aria-hidden="true" className="ml-0.5 align-super text-[10px] font-medium leading-none text-amber-800 dark:text-amber-300">other race</span> : null}
    </span>
  )
}
