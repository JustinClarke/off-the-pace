// "Example answer": a STATIC captured answer (see exampleAnswer.ts), with source chips like the drawer's NumberChip.
// Each chip is a button: hover, focus or tap shows the card id and label under the answer.
import { useState } from 'react'
import { motion, useReducedMotion } from 'framer-motion'
import { assistantEnabled } from '../../assistant/drawer/flag'
import { openAssistant } from '../../assistant/drawer/openAssistant'
import { useSiteMode } from '../../state/viewMode'
import {
  EXAMPLE_ANSWER, EXAMPLE_DATA_VERSION, EXAMPLE_QUESTION, EXAMPLE_SOURCES, LABEL_LEGEND,
  type ExampleLabel, type ExampleSource,
} from './exampleAnswer'

const HATCH = 'repeating-linear-gradient(135deg, rgba(148,163,184,0.28) 0 4px, transparent 4px 8px)'
const rise = { hidden: { opacity: 0, y: 14 }, show: { opacity: 1, y: 0 } }

function LabelPill({ label, fan }: { label: ExampleLabel; fan: boolean }) {
  const estimate = label === 'Estimate'
  return (
    <span
      className={[
        fan ? 'inline-block rounded border px-1.5 py-px text-[12px] font-medium' : 'inline-block rounded border px-1.5 py-px font-mono text-[9px] uppercase tracking-widest',
        estimate ? 'border-border text-muted' : 'border-[rgb(var(--color-accent))]/40 text-accent',
      ].join(' ')}
      style={estimate ? { backgroundImage: HATCH } : undefined}
    >
      {label}
    </span>
  )
}

function Chip({ text, source, active, onActivate, onDeactivate, onToggle }: {
  text: string
  source: ExampleSource
  active: boolean
  onActivate(): void
  onDeactivate(): void
  onToggle(): void
}) {
  const estimate = source.label === 'Estimate'
  return (
    <button
      type="button"
      onMouseEnter={onActivate}
      onMouseLeave={onDeactivate}
      onFocus={onActivate}
      onBlur={onDeactivate}
      onClick={onToggle}
      aria-pressed={active}
      aria-label={`${text}, ${source.label}, from card ${source.id}`}
      style={estimate ? { backgroundImage: HATCH } : undefined}
      className={[
        'inline-flex items-baseline rounded border px-1 align-baseline font-mono text-[0.95em] font-semibold text-[rgb(var(--color-text))] transition-colors',
        'focus-visible:outline focus-visible:outline-2 hover:border-[rgb(var(--color-accent))]/60',
        active ? 'border-[rgb(var(--color-accent))]' : 'border-border',
      ].join(' ')}
    >
      {text}
    </button>
  )
}

export default function ExampleAnswerPanel() {
  const reduce = useReducedMotion()
  const [active, setActive] = useState<keyof typeof EXAMPLE_SOURCES | null>(null)
  const [pinned, setPinned] = useState<keyof typeof EXAMPLE_SOURCES | null>(null)
  const shown = active ?? pinned
  const enabled = assistantEnabled()
  const fan = useSiteMode() === 'fan'
  // Fan view: nothing under 12px, sentence case, 40px buttons. Engineer keeps its original classes.
  const subHead = fan ? 'text-[13px] font-semibold text-muted' : 'text-[11px] font-semibold uppercase tracking-wider text-muted'

  return (
    <motion.section
      aria-labelledby="example-answer"
      variants={rise}
      initial={reduce ? undefined : 'hidden'}
      animate={reduce ? undefined : 'show'}
      className="min-w-0"
    >
      <div className="mb-2 flex items-baseline gap-2">
        <span className="inline-block h-3 w-[3px] rounded-full bg-[rgb(var(--color-accent))]" aria-hidden />
        <h2 id="example-answer" className={`whitespace-nowrap ${fan ? 'text-base' : 'text-[13px]'} font-semibold tracking-tight text-[rgb(var(--color-text))]`}>Example answer</h2>
        <span className={fan ? 'min-w-0 text-[13px] text-muted' : 'truncate font-mono text-[9px] uppercase tracking-widest text-muted/70'}>Captured, not live</span>
      </div>

      <div className="relative overflow-hidden rounded-xl border border-border bg-surface p-4 sm:p-5">
        <span aria-hidden className="absolute inset-x-0 top-0 h-[1.5px] bg-gradient-to-r from-transparent via-[rgb(var(--color-accent))]/60 to-transparent" />
        <p className={fan ? 'text-[13px] text-muted' : 'font-mono text-[9px] uppercase tracking-widest text-muted'}>
          Example answer, from the published data cards
        </p>

        <div className="mt-3 grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] lg:gap-6">
          <div className="min-w-0">
            <p className={subHead}>Question</p>
            <p className={`mt-0.5 ${fan ? 'text-[15px]' : 'text-[14px]'} font-medium text-[rgb(var(--color-text))]`}>{EXAMPLE_QUESTION}</p>
            <p className={`mt-3 ${subHead}`}>Answer</p>
            <p className={`mt-0.5 ${fan ? 'text-[15px]' : 'text-[14px]'} leading-relaxed text-[rgb(var(--color-text))]`}>
              {EXAMPLE_ANSWER.map((p, i) =>
                p.kind === 'text' ? (
                  <span key={i}>{p.text}</span>
                ) : (
                  <Chip
                    key={i}
                    text={p.text}
                    source={EXAMPLE_SOURCES[p.source]}
                    active={shown === p.source}
                    onActivate={() => setActive(p.source)}
                    onDeactivate={() => setActive(null)}
                    onToggle={() => setPinned((c) => (c === p.source ? null : p.source))}
                  />
                ),
              )}
            </p>
            <p className={`mt-2 min-h-[2rem] ${fan ? 'break-words text-[13px]' : 'text-[11px]'} leading-snug text-muted`} aria-live="polite">
              {shown ? (
                <>
                  <span className="font-mono text-[rgb(var(--color-text))]">{EXAMPLE_SOURCES[shown].id}</span>{' '}
                  <LabelPill label={EXAMPLE_SOURCES[shown].label} fan={fan} /> {EXAMPLE_SOURCES[shown].display}
                </>
              ) : (
                'Hover, focus or tap a number to see the card behind it.'
              )}
            </p>
          </div>

          <div className="min-w-0">
            <p className={subHead}>Sources</p>
            <ul className="mt-1 space-y-1.5">
              {Object.values(EXAMPLE_SOURCES).map((s) => (
                <li key={s.id} className="flex flex-wrap items-center gap-x-2 gap-y-1 rounded-lg border border-border/70 px-2.5 py-1.5">
                  <span className={`min-w-0 break-all font-mono ${fan ? 'text-[12px]' : 'text-[11px]'} text-[rgb(var(--color-text))]`}>{s.id}</span>
                  <LabelPill label={s.label} fan={fan} />
                </li>
              ))}
            </ul>
            <p className={`mt-2 ${fan ? 'text-[13px]' : 'text-[11px]'} leading-snug text-muted`}>{LABEL_LEGEND}</p>
            <p className={fan ? 'mt-1 text-[12px] text-muted' : 'mt-1 font-mono text-[9px] uppercase tracking-widest text-muted/70'}>
              Data version {EXAMPLE_DATA_VERSION}
            </p>
          </div>
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-border/60 pt-3">
          {enabled ? (
            <>
              <button
                type="button"
                onClick={() => openAssistant()}
                className={`inline-flex items-center gap-1 rounded-lg bg-[rgb(var(--color-accent))] px-3 py-1.5 ${fan ? 'min-h-[40px] text-[14px]' : 'text-[12px]'} font-semibold text-white transition-transform hover:scale-[1.04] active:scale-[0.98]`}
              >
                Ask a question
              </button>
              <button
                type="button"
                onClick={() => openAssistant(EXAMPLE_QUESTION)}
                className={`inline-flex items-center rounded-lg border border-border px-3 py-1.5 ${fan ? 'min-h-[40px] text-[14px]' : 'text-[12px]'} font-medium text-[rgb(var(--color-text))] transition-colors hover:border-[rgb(var(--color-accent))]/50 hover:text-accent`}
              >
                Try this question
              </button>
            </>
          ) : (
            <p className={`${fan ? 'text-[13px]' : 'text-[12px]'} text-muted`}>
              The assistant is not available yet; the example above shows the answer format.
            </p>
          )}
        </div>
      </div>
    </motion.section>
  )
}
