// "How it works": the data pipeline into the assistant, as a compact six-step strip. Every step is a claim
// checked against the repo: FastF1 / OpenF1 / Jolpica ingestion (ingestion/src), dbt staging -> intermediate -> marts
// (transform/models), fact cards (app/src/assistant/cards), the model named in worker/src/config.ts, and the
// number check in app/src/assistant/grounding.ts used by drawer/AnswerView.tsx (unmatched numbers are struck through).
import { motion, useReducedMotion } from 'framer-motion'
import { useSiteMode } from '../../state/viewMode'

interface Step {
  name: string
  kicker: string
  body: string
  /** Steps on the assistant side of the strip get the accent treatment. */
  assistant?: boolean
}

const STEPS: Step[] = [
  { name: 'Bronze', kicker: 'FastF1 · OpenF1 · Jolpica', body: 'Raw timing, laps, weather and results, stored as Parquet.' },
  { name: 'Silver', kicker: 'dbt', body: 'Cleaned and joined into consistent tables.' },
  { name: 'Gold', kicker: 'dbt marts', body: 'Analysis-ready tables behind every page.' },
  { name: 'Fact cards', kicker: 'The only source', body: 'Each number with its source, label and sample size.', assistant: true },
  { name: 'LLM', kicker: 'gpt-oss-20b', body: 'Reads only the cards and must cite them.', assistant: true },
  { name: 'Checker', kicker: 'Every number', body: 'Each number in the reply is matched to a card. Unmatched numbers are struck through.', assistant: true },
]

/** Fan wording for the same six steps, keyed by the Engineer step name: plain names, kickers and bodies. */
const FAN_STEPS: Record<string, Partial<Step>> = {
  Bronze: { kicker: 'From FastF1, OpenF1, Jolpica', body: 'Raw timing, laps, weather and results, saved as downloaded.' },
  Silver: { kicker: 'Tidy up' },
  Gold: { kicker: 'Ready to use', body: 'The tables behind every page.' },
  'Fact cards': { body: 'Each number with where it came from, its label and how much data is behind it.' },
  LLM: { name: 'AI model', kicker: 'gpt-oss-20b' },
  Checker: { name: 'Number check', kicker: 'Every number' },
}

const rise = { hidden: { opacity: 0, y: 14 }, show: { opacity: 1, y: 0 } }

function Arrow({ className = '' }: { className?: string }) {
  return (
    <svg width="14" height="14" viewBox="0 0 14 14" fill="none" className={className} aria-hidden>
      <path d="M2 7h9M7 3l4 4-4 4" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

export default function HowItWorks() {
  const reduce = useReducedMotion()
  const fan = useSiteMode() === 'fan'
  const steps = fan ? STEPS.map((s) => ({ ...s, ...FAN_STEPS[s.name] })) : STEPS
  return (
    <motion.section
      aria-labelledby="how-it-works"
      variants={rise}
      initial={reduce ? undefined : 'hidden'}
      animate={reduce ? undefined : 'show'}
      className="min-w-0"
    >
      <div className="mb-2 flex items-baseline gap-2">
        <span className="inline-block h-3 w-[3px] rounded-full bg-[rgb(var(--color-accent))]" aria-hidden />
        <h2 id="how-it-works" className={`whitespace-nowrap ${fan ? 'text-base' : 'text-[13px]'} font-semibold tracking-tight text-[rgb(var(--color-text))]`}>{fan ? 'The six steps' : 'The pipeline'}</h2>
        <span className={fan ? 'min-w-0 text-[13px] text-muted' : 'truncate font-mono text-[9px] uppercase tracking-widest text-muted/70'}>From raw timing to a checked answer</span>
      </div>
      <ol className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-6 lg:gap-0">
        {steps.map((s, i) => (
          <li
            key={s.name}
            className={[
              'relative flex min-w-0 flex-col rounded-xl border bg-surface p-3 lg:rounded-none lg:first:rounded-l-xl lg:last:rounded-r-xl lg:[&:not(:first-child)]:-ml-px',
              s.assistant ? 'border-[rgb(var(--color-accent))]/30' : 'border-border',
            ].join(' ')}
          >
            <div className="flex items-center justify-between">
              <span className={fan ? 'text-[12px] font-semibold tabular-nums text-muted' : 'font-mono text-[9px] uppercase tracking-widest text-muted'}>
                {String(i + 1).padStart(2, '0')}
              </span>
              {i < steps.length - 1 && <Arrow className="hidden text-muted/50 lg:block" />}
            </div>
            <h3 className={`mt-1 ${fan ? 'text-[15px]' : 'text-[14px]'} font-semibold tracking-tight text-[rgb(var(--color-text))]`}>{s.name}</h3>
            <span className={fan ? 'text-[12px] font-medium leading-snug text-muted' : 'font-mono text-[9px] uppercase tracking-widest text-muted/80'}>{s.kicker}</span>
            <p className={`mt-1.5 ${fan ? 'text-[13px]' : 'text-[12px]'} leading-snug text-muted`}>{s.body}</p>
          </li>
        ))}
      </ol>
    </motion.section>
  )
}
