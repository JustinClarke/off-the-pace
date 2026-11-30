// Command palette: a TopBar trigger plus a modal feature search. Hotkeys: Cmd/Ctrl+K anywhere, "/" when not typing.
// Matching lives in nav/searchIndex.ts (no data fetch). Combobox/listbox pattern with aria-activedescendant.
import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'
import * as Dialog from '@radix-ui/react-dialog'
import { useNavigate } from 'react-router-dom'
import PillarIcon from './PillarIcon'
import { search, suggestions } from '../../nav/searchIndex'
import type { SearchEntry } from '../../nav/searchIndex'
import { assistantEnabled } from '../../assistant/drawer/flag'
import { openAssistant } from '../../assistant/drawer/openAssistant'
import { useSiteMode } from '../../state/viewMode'

type Row =
  | { kind: 'route'; id: string; entry: SearchEntry }
  | { kind: 'ask'; id: string }

interface Group {
  title: string
  rows: Row[]
}

function isTyping(el: Element | null): boolean {
  if (!el) return false
  const tag = el.tagName
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || (el as HTMLElement).isContentEditable
}

const isMac = typeof navigator !== 'undefined' && /mac|iphone|ipad/i.test(navigator.platform || navigator.userAgent)

function SearchGlyph({ size = 16 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" aria-hidden>
      <circle cx="11" cy="11" r="6.5" />
      <path d="M16 16l4.5 4.5" />
    </svg>
  )
}

function Kbd({ children }: { children: React.ReactNode }) {
  return (
    <kbd className="rounded border border-border bg-[rgb(var(--color-bg))] px-1.5 py-px font-mono text-[10px] leading-4 text-muted">
      {children}
    </kbd>
  )
}

export default function SearchPalette() {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [active, setActive] = useState(0)
  const navigate = useNavigate()
  const listId = useId()
  const listRef = useRef<HTMLDivElement>(null)
  const askEnabled = assistantEnabled()
  const fan = useSiteMode() === 'fan'

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const mod = e.metaKey || e.ctrlKey
      if (mod && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        setOpen((o) => !o)
      } else if (e.key === '/' && !mod && !e.altKey && !isTyping(document.activeElement)) {
        e.preventDefault()
        setOpen(true)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const trimmed = query.trim()
  const groups = useMemo<Group[]>(() => {
    const out: Group[] = []
    if (!trimmed) {
      out.push({ title: 'Popular starting points', rows: suggestions().map((entry) => ({ kind: 'route', id: entry.path, entry })) })
      return out
    }
    const bySection = new Map<string, Group>()
    for (const { entry } of search(trimmed, 8)) {
      const secKey = fan ? entry.fanSection : entry.section
      let g = bySection.get(secKey)
      if (!g) {
        g = { title: fan ? entry.fanSection : entry.section, rows: [] }
        bySection.set(secKey, g)
        out.push(g)
      }
      g.rows.push({ kind: 'route', id: entry.path, entry })
    }
    if (askEnabled) out.push({ title: 'Not finding it?', rows: [{ kind: 'ask', id: '__ask' }] })
    return out
  }, [trimmed, askEnabled, fan])

  const flat = useMemo(() => groups.flatMap((g) => g.rows), [groups])
  const noResults = !!trimmed && !flat.some((r) => r.kind === 'route')
  const optionId = (r: Row) => `${listId}-${r.id.replace(/[^a-z0-9]/gi, '_')}`
  const activeRow = flat[Math.min(active, flat.length - 1)]

  const close = useCallback((next: boolean) => {
    setOpen(next)
    if (!next) {
      setQuery('')
      setActive(0)
    }
  }, [])

  const choose = useCallback((row: Row | undefined) => {
    if (!row) return
    const q = query.trim()
    close(false)
    if (row.kind === 'ask') openAssistant(q)
    else navigate(row.entry.path)
  }, [close, navigate, query])

  useEffect(() => {
    if (!open || !activeRow) return
    document.getElementById(optionId(activeRow))?.scrollIntoView({ block: 'nearest' })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, open, activeRow?.id])

  const onInputKey = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      setActive((a) => (flat.length ? (a + 1) % flat.length : 0))
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      setActive((a) => (flat.length ? (a - 1 + flat.length) % flat.length : 0))
    } else if (e.key === 'Enter') {
      e.preventDefault()
      choose(activeRow)
    } else if (e.key === 'Home' && !query) {
      setActive(0)
    }
  }

  return (
    <Dialog.Root open={open} onOpenChange={close}>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label="Search features"
        aria-keyshortcuts="Control+K Meta+K /"
        className="inline-flex h-9 items-center justify-center gap-2 rounded-lg border border-border bg-[rgb(var(--color-bg))] px-2.5 text-muted transition-colors hover:border-[rgb(var(--color-accent))]/60 hover:text-[rgb(var(--color-text))] sm:w-56 sm:justify-start md:w-64"
      >
        <SearchGlyph />
        <span className="hidden flex-1 truncate text-left text-xs sm:inline">Search features…</span>
        <span className="hidden items-center gap-0.5 sm:inline-flex">
          <Kbd>{isMac ? '⌘' : 'Ctrl'}</Kbd>
          <Kbd>K</Kbd>
        </span>
      </button>

      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-[60] bg-black/60 backdrop-blur-[2px]" />
        <Dialog.Content
          aria-describedby={undefined}
          className="fixed left-1/2 top-[8vh] z-[61] flex max-h-[min(34rem,84vh)] w-[calc(100vw-1.5rem)] max-w-xl -translate-x-1/2 flex-col overflow-hidden rounded-xl border border-border bg-surface shadow-2xl outline-none sm:top-[14vh]"
        >
          <Dialog.Title className="sr-only">Search features</Dialog.Title>
          <div className="flex items-center gap-3 border-b border-border px-4">
            <span className="text-[rgb(var(--color-accent))]"><SearchGlyph size={18} /></span>
            <input
              value={query}
              onChange={(e) => { setQuery(e.target.value); setActive(0) }}
              onKeyDown={onInputKey}
              role="combobox"
              aria-expanded="true"
              aria-controls={listId}
              aria-autocomplete="list"
              aria-activedescendant={activeRow ? optionId(activeRow) : undefined}
              aria-label="Search features"
              placeholder="Try “pit stops”, “who’s best in the wet”, “hamilton vs russell”"
              autoComplete="off"
              autoCorrect="off"
              spellCheck={false}
              className="h-14 min-w-0 flex-1 bg-transparent text-[15px] text-[rgb(var(--color-text))] placeholder:text-muted/60 focus:outline-none"
            />
            <Kbd>Esc</Kbd>
          </div>

          <div ref={listRef} id={listId} role="listbox" aria-label="Results" className="overflow-y-auto overscroll-contain p-2">
            {noResults && (
              <div className="px-3 pb-2 pt-6 text-center" role="status">
                <p className="text-sm text-[rgb(var(--color-text))]">No feature matches “{trimmed}”</p>
                <p className="mt-1 text-xs text-muted">Try a simpler word: rain, pit stop, safety car, tyres, teammate.</p>
              </div>
            )}
            {groups.map((g) => (
              <div key={g.title} role="group" aria-labelledby={`${listId}-g-${g.title.replace(/\W/g, '')}`} className="mb-1">
                <div id={`${listId}-g-${g.title.replace(/\W/g, '')}`} className="px-3 pb-1 pt-2 font-mono text-[9px] uppercase tracking-widest text-muted/80">
                  {g.title}
                </div>
                {g.rows.map((row) => {
                  const idx = flat.indexOf(row)
                  const isActive = idx === active
                  return (
                    <div
                      key={row.id}
                      id={optionId(row)}
                      role="option"
                      aria-selected={isActive}
                      onMouseMove={() => { if (!isActive) setActive(idx) }}
                      onClick={() => choose(row)}
                      className={[
                        'flex cursor-pointer items-center gap-3 rounded-lg border px-3 py-2.5 transition-colors',
                        isActive
                          ? 'border-[rgb(var(--color-accent))]/40 bg-[rgb(var(--color-accent))]/10'
                          : 'border-transparent',
                      ].join(' ')}
                    >
                      <span className={[
                        'flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-border bg-[rgb(var(--color-bg))]',
                        isActive ? 'text-[rgb(var(--color-accent))]' : 'text-muted',
                      ].join(' ')}>
                        {row.kind === 'route' ? <PillarIcon id={row.entry.pillar} /> : <SearchGlyph size={15} />}
                      </span>
                      <span className="min-w-0 flex-1">
                        {row.kind === 'route' ? (
                          <>
                            <span className="block truncate text-[13px] font-semibold text-[rgb(var(--color-text))]">{fan ? row.entry.fanTitle : row.entry.label}</span>
                            <span className="block truncate text-xs text-muted">{fan ? row.entry.fanHook : row.entry.description}</span>
                          </>
                        ) : (
                          <>
                            <span className="block truncate text-[13px] font-semibold text-[rgb(var(--color-text))]">Ask the assistant: “{trimmed}”</span>
                            <span className="block truncate text-xs text-muted">Get an answer grounded in the data, with sources</span>
                          </>
                        )}
                      </span>
                      {isActive && <span className="hidden shrink-0 font-mono text-[10px] text-muted sm:inline">↵</span>}
                    </div>
                  )
                })}
              </div>
            ))}
          </div>

          <div className="hidden items-center gap-4 border-t border-border px-4 py-2 font-mono text-[10px] text-muted sm:flex">
            <span className="inline-flex items-center gap-1"><Kbd>↑</Kbd><Kbd>↓</Kbd> navigate</span>
            <span className="inline-flex items-center gap-1"><Kbd>↵</Kbd> open</span>
            <span className="inline-flex items-center gap-1"><Kbd>Esc</Kbd> close</span>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
