// AX-14: the chat drawer. A modal dialog: focus moves in on open and returns to the opener on close, Tab is trapped
// while open, Escape closes. The log is aria-live="polite". The slide-in animation is off under prefers-reduced-motion.
// 16px gutters, no horizontal scroll at 320px. The Worker returns one reply per round, so a pending question shows step
// progress, then the checked answer.
import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react'
import { ErrorBoundary } from '../../ui/feedback/ErrorBoundary'
import AnswerView from './AnswerView'
import { MARK_TIPS } from './cardWords'
import { MarkSign } from './NumberChip'
import TurnstileGate from './TurnstileGate'
import { ERROR_TEXT, type Turn } from './useChat'

export interface ChatApi {
  turns: Turn[]
  busy: boolean
  send(question: string): void | Promise<void>
  clear(): void
}

interface Props {
  open: boolean
  onClose(): void
  chat: ChatApi
  /** Attach the Turnstile mount point (the launcher owns the token source). */
  turnstileRef?: React.Ref<HTMLDivElement>
  /** Put text in the input (not sent). A new nonce re-applies the same text. */
  prefill?: { text: string; nonce: number }
}

export const SAMPLE_QUESTIONS = [
  'Was Verstappen faster than P\u00e9rez at the 2023 S\u00e3o Paulo Grand Prix?',
  'How often does a safety car come out?',
  'How did Hamilton finish at the 2021 Abu Dhabi Grand Prix?',
] as const

const FOCUSABLE = 'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]), select, summary, [tabindex]:not([tabindex="-1"])'

export default function ChatDrawer({ open, onClose, chat, turnstileRef, prefill }: Props) {
  const panel = useRef<HTMLDivElement>(null)
  const input = useRef<HTMLTextAreaElement>(null)
  const [draft, setDraft] = useState(() => prefill?.text.slice(0, 600) ?? '')

  // A prefill from outside (the launcher) fills the draft; it is never sent automatically.
  const [appliedPrefill, setAppliedPrefill] = useState(prefill)
  if (prefill !== appliedPrefill) {
    setAppliedPrefill(prefill)
    if (prefill) setDraft(prefill.text.slice(0, 600))
  }

  // Focus in on open, back to the opener on close.
  useEffect(() => {
    if (!open) return
    const opener = document.activeElement as HTMLElement | null
    input.current?.focus()
    return () => {
      if (opener && typeof opener.focus === 'function') opener.focus()
    }
  }, [open])

  // Keep the newest turn in view, from its question down: a long answer is read from the top.
  const log = useRef<HTMLDivElement>(null)
  const turnCount = chat.turns.length
  const lastStatus = chat.turns[turnCount - 1]?.status
  useEffect(() => {
    if (!open) return
    const articles = log.current?.querySelectorAll('article')
    articles?.[articles.length - 1]?.scrollIntoView?.({ block: 'start' })
  }, [open, turnCount, lastStatus])

  if (!open) return null

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'Escape') {
      e.stopPropagation()
      onClose()
      return
    }
    if (e.key !== 'Tab' || !panel.current) return
    const items = [...panel.current.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((el) => el.offsetParent !== null || el === document.activeElement)
    if (items.length === 0) return
    const first = items[0]
    const last = items[items.length - 1]
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault()
      last.focus()
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault()
      first.focus()
    }
  }

  const submit = (e: FormEvent) => {
    e.preventDefault()
    const q = draft.trim()
    if (!q || chat.busy) return
    setDraft('')
    void chat.send(q)
  }

  const quiet = 'min-h-11 rounded-full px-3 text-[13px] text-muted hover:text-[rgb(var(--color-text))] focus-visible:outline focus-visible:outline-2'
  const action = 'min-h-11 rounded-full border border-border px-4 text-[13px] font-medium focus-visible:outline focus-visible:outline-2'

  return (
    <div className="fixed inset-0 z-[60]" onKeyDown={onKeyDown}>
      <div className="absolute inset-0 bg-black/50" onClick={onClose} aria-hidden />
      <div
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-label="Ask the assistant"
        className="absolute inset-y-0 right-0 flex w-full max-w-full flex-col border-l border-border bg-surface shadow-xl animate-slide-up motion-reduce:animate-none sm:w-[30rem]"
      >
        <header className="flex items-center justify-between gap-2 border-b border-border py-2 pl-4 pr-2">
          <div className="min-w-0">
            <h2 className="text-base font-semibold">Ask the assistant</h2>
            <p className="text-xs text-muted">Answers from 2018&ndash;2025 race data</p>
          </div>
          <div className="flex shrink-0 items-center">
            {chat.turns.length > 0 ? (
              <button type="button" className={quiet} onClick={chat.clear}>
                New chat
              </button>
            ) : null}
            <button type="button" className={`${quiet} min-w-11 text-xl leading-none`} aria-label="Close the assistant" onClick={onClose}>
              &times;
            </button>
          </div>
        </header>

        <div ref={log} role="log" aria-live="polite" aria-label="Conversation" className="min-h-0 flex-1 space-y-6 overflow-y-auto overflow-x-hidden px-4 py-4">
          {chat.turns.length === 0 ? (
            <div className="space-y-4" data-testid="empty-state">
              <p className="text-[15px] leading-relaxed">
                Ask about a race, a driver or a season. Numbers come from this site&apos;s data: tap one to see where. Answers that fail our data check are not shown.
              </p>
              <div className="space-y-2">
                <p className="text-[13px] font-medium text-muted">Try a question</p>
                <ul className="space-y-2">
                  {SAMPLE_QUESTIONS.map((q) => (
                    <li key={q}>
                      <button
                        type="button"
                        className="min-h-11 w-full rounded-xl border border-border bg-[rgb(var(--color-bg))] px-3 py-2 text-left text-sm hover:border-[rgb(var(--color-text-muted))] focus-visible:outline focus-visible:outline-2"
                        onClick={() => {
                          setDraft(q)
                          input.current?.focus()
                        }}
                      >
                        {q}
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
              <details className="rounded-xl border border-border text-[13px]">
                <summary className="flex min-h-11 cursor-pointer items-center rounded-xl px-3 font-medium text-muted focus-visible:outline focus-visible:outline-2">
                  What the marks on numbers mean
                </summary>
                <dl className="space-y-2 px-3 pb-3">
                  {(['measured', 'calculated', 'estimate', 'unavailable'] as const).map((mark) => (
                    <div key={mark}>
                      <dt className="font-semibold capitalize">
                        {mark}
                        {mark === 'unavailable' ? ' —' : <MarkSign mark={mark} />}
                      </dt>
                      <dd className="text-muted">{MARK_TIPS[mark]}</dd>
                    </div>
                  ))}
                </dl>
              </details>
            </div>
          ) : null}

          {chat.turns.map((t) => (
            <article key={t.id} className="scroll-mt-4 space-y-3" aria-label={`Question: ${t.question}`}>
              <p className="ml-auto w-fit max-w-[85%] break-words rounded-2xl rounded-br-md bg-[rgb(var(--color-text)/0.08)] px-3.5 py-2 text-[15px]">{t.question}</p>
              {t.status === 'pending' ? (
                <p className="flex items-center gap-2 text-[13px] text-muted" data-testid="step-progress">
                  <span aria-hidden className="h-2 w-2 shrink-0 animate-pulse rounded-full bg-[rgb(var(--color-accent))] motion-reduce:animate-none" />
                  {t.steps.length ? t.steps[t.steps.length - 1] : 'Working...'}
                </p>
              ) : null}
              {t.status === 'error' && t.error ? (
                <div role="alert" className="space-y-2 rounded-xl border border-rose-500/40 bg-rose-500/10 p-3 text-sm" data-testid={`error-${t.error.kind}`}>
                  <p>{t.error.text}</p>
                  {t.error.kind === 'updated' ? (
                    <button type="button" className={action} onClick={() => window.location.reload()}>
                      Reload
                    </button>
                  ) : null}
                  {t.error.kind === 'abuse' || t.error.kind === 'network' || t.error.kind === 'upstream' || t.error.kind === 'data' ? (
                    <button type="button" className={action} disabled={chat.busy} onClick={() => void chat.send(t.question)}>
                      Try again
                    </button>
                  ) : null}
                </div>
              ) : null}
              {t.status === 'done' && t.result?.withheld ? (
                <div className="space-y-2 rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-sm" data-testid="withheld-answer">
                  <p>{t.result.answer}</p>
                  <button type="button" className={action} disabled={chat.busy} onClick={() => void chat.send(t.question)}>
                    Try again
                  </button>
                </div>
              ) : null}
              {t.status === 'done' && t.result && !t.result.withheld && t.sources ? (
                <ErrorBoundary fallback={<p className="text-[13px] text-muted">{ERROR_TEXT.data}</p>}>
                  <AnswerView
                    answer={t.result.answer}
                    sources={t.sources}
                    notes={t.result.notes}
                    chartIds={t.result.chartIds}
                    links={t.result.links}
                    repairSkipped={t.result.repairSkipped}
                    heldKinds={t.result.heldKinds}
                    onNavigate={onClose}
                  />
                </ErrorBoundary>
              ) : null}
            </article>
          ))}
        </div>

        <TurnstileGate ref={turnstileRef} />

        <form onSubmit={submit} className="border-t border-border px-4 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-3">
          <label htmlFor="assistant-question" className="sr-only">
            Your question
          </label>
          <div className="flex items-end gap-2">
            <textarea
              id="assistant-question"
              ref={input}
              rows={2}
              value={draft}
              maxLength={600}
              placeholder="Ask about a race or driver"
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault()
                  submit(e)
                }
              }}
              className="min-w-0 flex-1 resize-none rounded-xl border border-border bg-[rgb(var(--color-bg))] px-3 py-2 text-base sm:text-sm"
            />
            <button
              type="submit"
              disabled={chat.busy || !draft.trim()}
              className="min-h-11 rounded-full bg-[rgb(var(--color-text))] px-4 text-sm font-semibold text-[rgb(var(--color-bg))] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 disabled:opacity-40"
            >
              Send
            </button>
          </div>
          <p className="mt-2 text-xs text-muted">An AI writes these answers and can get things wrong.</p>
        </form>
      </div>
    </div>
  )
}
