// AX-14: the entry point AppShell lazy-loads only when the build flag is on. Holds the conversation (so closing
// the drawer keeps it), the opener button, and the Turnstile token source. Everything heavy (DuckDB, the card
// parquet, the registry) loads on the first question, not here.
import { useEffect, useMemo, useState } from 'react'
import type { PageContext } from '../core/preload'
import { routeParams } from '../../nav/routeParams'
import { useSiteMode } from '../../state/viewMode'
import ChatDrawer from './ChatDrawer'
import { turnstileSiteKey, workerUrl } from './flag'
import { OPEN_ASSISTANT_EVENT, type OpenAssistantDetail } from './openAssistant'
import { createTurnstile } from './turnstile'
import { useChat } from './useChat'

// The page the visitor is on when the question is sent (read at send time, from the address bar).
function getPage(): PageContext | null {
  const route = window.location.pathname
  if (!routeParams[route]) return null
  const params: Record<string, string> = {}
  new URLSearchParams(window.location.search).forEach((v, k) => {
    params[k] = v
  })
  return { route, params }
}

const loadRuntime = () => import('./runtime').then((m) => m.loadDrawerRuntime())

const ENGINEER_BUTTON = 'fixed bottom-4 right-4 z-30 min-h-11 rounded-full border border-border bg-surface px-4 text-sm font-medium shadow-lg hover:text-accent focus-visible:outline focus-visible:outline-2'
// Fan view must not hide content. Below 1400px the button sits in the strip AppShell reserves under the page; from
// 1400px it shrinks to a round icon (the name stays for screen readers) that fits in the page's side margin.
const FAN_BUTTON = 'fixed bottom-1.5 right-4 z-30 min-h-11 rounded-full border border-border bg-surface px-4 text-sm font-medium shadow-sm hover:text-accent focus-visible:outline focus-visible:outline-2 min-[1400px]:bottom-4 min-[1400px]:right-2.5 min-[1400px]:inline-flex min-[1400px]:w-11 min-[1400px]:items-center min-[1400px]:justify-center min-[1400px]:px-0 min-[1400px]:shadow-lg'

export default function AssistantLauncher() {
  const [open, setOpen] = useState(false)
  const [prefill, setPrefill] = useState<{ text: string; nonce: number } | undefined>()
  // Other pages open the drawer (optionally with a question in the input) through a window event.
  useEffect(() => {
    let nonce = 0
    const onOpen = (e: Event) => {
      const q = (e as CustomEvent<OpenAssistantDetail | null>).detail?.question
      if (typeof q === 'string' && q.trim()) setPrefill({ text: q, nonce: ++nonce })
      setOpen(true)
    }
    window.addEventListener(OPEN_ASSISTANT_EVENT, onOpen)
    return () => window.removeEventListener(OPEN_ASSISTANT_EVENT, onOpen)
  }, [])
  const turnstile = useMemo(() => createTurnstile(turnstileSiteKey()), [])
  const chat = useChat({ endpoint: workerUrl(), loadRuntime, getTurnstileToken: () => turnstile.getToken(), getPage })
  const fan = useSiteMode() === 'fan'

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-haspopup="dialog"
        aria-expanded={open}
        title={fan ? 'Ask the data' : undefined}
        className={fan ? FAN_BUTTON : ENGINEER_BUTTON}
      >
        <span className="inline-flex items-center gap-2">
          <svg aria-hidden="true" viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12z" />
          </svg>
          <span className={fan ? 'min-[1400px]:sr-only' : undefined}>Ask the data</span>
        </span>
      </button>
      <ChatDrawer open={open} onClose={() => setOpen(false)} chat={chat} turnstileRef={turnstile.attach} prefill={prefill} />
    </>
  )
}
