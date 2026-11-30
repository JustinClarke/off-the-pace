// Shared chrome for every analytical feature: title, hook, audience panels, methodology drawer,
// provenance footer, CSV export, and standard loading/empty/error states.
// Fan view (see _roadmap/_ui/fan-view-plan.md) gets its own header, a closed "What am I looking at?" disclosure in
// place of the audience tabs, a plain footer and the Fan loading/empty/error states. Engineer markup is unchanged.
// The Fan/Engineer switch lives only in the top bar.
import { ReactNode, useState } from 'react'
import * as Dialog from '@radix-ui/react-dialog'
import { useLocation } from 'react-router-dom'
import DataBoundary from '../feedback/DataBoundary'
import { downloadCsv } from '../../lib/csv'
import type { ProvenanceMeta } from '../methodology'
import { fanPillar, fanRoute } from '../../nav/fanCopy'
import { routes } from '../../nav/routes'
import InfoDisclosure from '../fan/InfoDisclosure'
import { assistantEnabled } from '../../assistant/drawer/flag'
import { openAssistant } from '../../assistant/drawer/openAssistant'
import { useEffectiveMode } from '../../state/viewMode'
import type { ViewMode } from '../../state/viewMode'

export interface AudienceBadge {
  label: string
  content: string
}

interface FeaturePageProps {
  title: string
  hook: string
  badges?: AudienceBadge[]
  /** Methodology drawer body JSX or plain string */
  methodology?: ReactNode
  /** Deep-link into the docs site */
  methodologyHref?: string
  provenance?: ProvenanceMeta
  /** CSV rows emitted when the user clicks "Export CSV" */
  csvRows?: Record<string, unknown>[]
  csvFilename?: string
  /** Query state forwarded from the feature's useQuery call */
  isLoading?: boolean
  error?: Error | null
  isEmpty?: boolean
  /** Widen the content column (for two-pane / control-rail layouts like the simulator). */
  wide?: boolean
  /**
   * Fan view only: plain-English notes shown in the "What am I looking at?" disclosure instead of the badges.
   * Any caveat in the badges must survive here in plain words. Omit to show the badges as they are.
   */
  fanNotes?: ReactNode
  /** Fan view only: friendlier empty-state hint, e.g. "Try another race." */
  fanEmptyHint?: string
  children: ReactNode
}

const PANEL_STYLES: Record<string, { tab: string; panel: string }> = {
  'What It Means': {
    tab: 'data-[active=true]:text-blue-400 data-[active=true]:border-b-blue-400',
    panel: 'border-blue-500/20 bg-blue-500/5',
  },
  'Why It Matters': {
    tab: 'data-[active=true]:text-emerald-400 data-[active=true]:border-b-emerald-400',
    panel: 'border-emerald-500/20 bg-emerald-500/5',
  },
  "How It's Calculated": {
    tab: 'data-[active=true]:text-violet-400 data-[active=true]:border-b-violet-400',
    panel: 'border-violet-500/20 bg-violet-500/5',
  },
}

const CALC_TAB = "How It's Calculated"

function AudienceTabs({ badges, mode }: { badges: AudienceBadge[]; mode: ViewMode }) {
  // Engineer opens the calculation tab; Fan opens the first (What It Means). The parent keys this by mode.
  const initial = mode === 'engineer' ? badges.find(b => b.label === CALC_TAB)?.label ?? badges[0]?.label : badges[0]?.label
  const [active, setActive] = useState<string | null>(initial ?? null)

  return (
    <div className="mt-3">
      {/* Tab row */}
      <div className="flex gap-0 border-b border-border">
        {badges.map(b => {
          const isActive = active === b.label
          const styles = PANEL_STYLES[b.label] ?? { tab: '', panel: '' }
          return (
            <button
              key={b.label}
              data-active={isActive}
              onClick={() => setActive(isActive ? null : b.label)}
              className={`text-xs px-3 py-2.5 -mb-px border-b-2 border-transparent text-muted transition-colors hover:text-[rgb(var(--color-text))] ${styles.tab}`}
            >
              {b.label}
            </button>
          )
        })}
      </div>

      {/* Panel */}
      {active && (() => {
        const badge = badges.find(b => b.label === active)!
        const styles = PANEL_STYLES[active] ?? { tab: '', panel: '' }
        return (
          <div className={`text-xs text-muted leading-relaxed px-3 py-2.5 border-x border-b rounded-b ${styles.panel}`}>
            {badge.content}
          </div>
        )
      })()}
    </div>
  )
}

function MethodologyDrawer({
  content,
  href,
  prominent,
  fan,
  plain,
}: {
  content: ReactNode
  href?: string
  prominent?: boolean
  fan?: boolean
  /** Fan view: the page's plain-English notes. The technical method then sits behind a closed disclosure. */
  plain?: ReactNode
}) {
  const technical = (
    <div className="text-sm text-muted leading-relaxed prose prose-invert prose-sm max-w-none">
      {content}
    </div>
  )
  return (
    <Dialog.Root>
      <Dialog.Trigger asChild>
        <button className={fan
          ? 'inline-flex h-10 items-center rounded-lg border border-border px-4 text-[14px] font-medium text-[rgb(var(--color-text))] transition-colors hover:border-[rgb(var(--color-accent))]/60'
          : prominent
          ? 'text-xs px-3 py-1.5 rounded border border-border text-[rgb(var(--color-text))] hover:border-accent transition-colors'
          : 'text-xs text-muted hover:text-accent transition-colors underline underline-offset-2'}>
          {fan ? 'How we worked this out →' : 'How this is calculated →'}
        </button>
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 bg-black/50 z-40" />
        <Dialog.Content style={{ backgroundColor: 'rgb(var(--color-bg))' }} className="fixed right-0 top-0 h-full w-full max-w-md border-l border-border z-50 overflow-y-auto p-6 flex flex-col gap-4">
          <div className="flex items-center justify-between">
            <Dialog.Title className="text-base font-semibold">{fan ? 'How we worked this out' : 'Methodology'}</Dialog.Title>
            <Dialog.Close className="-mr-2 inline-flex h-9 w-9 items-center justify-center rounded-md text-muted hover:text-[rgb(var(--color-text))] transition-colors text-xl leading-none">
              ×
            </Dialog.Close>
          </div>
          {fan && plain ? (
            <>
              <div className="text-[14px] leading-relaxed text-muted">{plain}</div>
              <InfoDisclosure label="Technical details" className="shrink-0">{technical}</InfoDisclosure>
            </>
          ) : technical}
          {href && (
            <a
              href={href}
              target="_blank"
              rel="noopener noreferrer"
              className="mt-auto text-xs text-accent hover:underline"
            >
              Full reference documentation →
            </a>
          )}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}

function ProvenanceFooter({ meta, prominent }: { meta: ProvenanceMeta; prominent?: boolean }) {
  const parts: string[] = []
  if (meta.fitDate) parts.push(`fit ${meta.fitDate}`)
  if (meta.dataWindow) parts.push(meta.dataWindow)
  if (meta.nObs !== undefined) parts.push(`n=${meta.nObs.toLocaleString()}`)
  if (meta.modelVersion) parts.push(`v${meta.modelVersion}`)
  if (meta.datasetFingerprint) parts.push(`sha:${meta.datasetFingerprint.slice(0, 8)}`)
  if (meta.dataVersion) parts.push(`data:${meta.dataVersion.slice(0, 8)}`)
  if (meta.labelVersion) parts.push(`label ${meta.labelVersion}`)
  if (!parts.length) return null
  if (prominent) {
    return (
      <div className="rounded-lg border border-border bg-[rgb(var(--color-bg))] px-3 py-2" data-testid="provenance-prominent">
        <p className="font-mono text-[9px] uppercase tracking-widest text-muted">Provenance</p>
        <p className="text-xs text-[rgb(var(--color-text))] font-mono">{parts.join(' · ')}</p>
      </div>
    )
  }
  return (
    <p className="text-xs text-muted/60 font-mono">
      {parts.join(' · ')}
    </p>
  )
}

export default function FeaturePage({
  title,
  hook,
  badges,
  methodology,
  methodologyHref,
  provenance,
  csvRows,
  csvFilename,
  isLoading,
  error,
  isEmpty,
  wide,
  fanNotes,
  fanEmptyHint,
  children,
}: FeaturePageProps) {
  const { pathname } = useLocation()
  const mode = useEffectiveMode(pathname)
  const engineer = mode === 'engineer'
  const fan = !engineer ? fanRoute(pathname) : undefined
  const shownTitle = fan?.title ?? title
  const shownHook = fan?.hook ?? hook
  const [copied, setCopied] = useState(false)

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(window.location.href)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1800)
    } catch {
      setCopied(false)
    }
  }

  const headerBtn = 'inline-flex h-8 items-center gap-1.5 rounded-lg border border-border px-2.5 text-xs text-muted transition-colors hover:border-[rgb(var(--color-accent))]/60 hover:text-[rgb(var(--color-text))]'

  const actions = (
    <span className="ml-auto flex items-center gap-2">
      {assistantEnabled() && (
        <button
          type="button"
          className={headerBtn}
          onClick={() => openAssistant(`${shownTitle}: what does this show, and how far should I trust it?`)}
        >
          Ask about this
        </button>
      )}
      <button type="button" className={headerBtn} onClick={copyLink} aria-live="polite">
        {copied ? 'Copied' : 'Copy link'}
      </button>
    </span>
  )

  if (!engineer) {
    const route = routes.find((r) => r.path === pathname)
    const kicker = route ? fanPillar(route.pillar)?.label : undefined
    const notes = fanNotes ?? (badges && badges.length > 0 ? (
      <dl className="flex flex-col gap-3">
        {badges.map((b) => (
          <div key={b.label}>
            <dt className="text-[13px] font-semibold text-[rgb(var(--color-text))]">{b.label}</dt>
            <dd className="mt-0.5">{b.content}</dd>
          </div>
        ))}
      </dl>
    ) : null)
    // A wide page has no side margin from 1400px, so it leaves room on the right for the round assistant button.
    return (
      <div data-view="fan" className={`${wide ? 'max-w-7xl min-[1400px]:pr-16' : 'max-w-5xl'} mx-auto flex flex-col gap-6 px-4 py-6 sm:px-6 sm:py-10`}>
        <header className="flex flex-col gap-2">
          <div className="flex flex-wrap items-center gap-2">
            {kicker && <p className="font-mono text-[11px] uppercase tracking-widest text-accent">{kicker}</p>}
            {actions}
          </div>
          <h1 className="text-3xl font-bold tracking-tight sm:text-4xl">{shownTitle}</h1>
          <p className="max-w-2xl text-base leading-relaxed text-muted">{shownHook}</p>
          {notes && <InfoDisclosure label="What am I looking at?" className="mt-2">{notes}</InfoDisclosure>}
        </header>

        <DataBoundary isLoading={isLoading ?? false} error={error ?? null} isEmpty={isEmpty} fan fanEmptyHint={fanEmptyHint}>
          {children}
        </DataBoundary>

        <footer className="flex flex-col gap-3 border-t border-border pt-4">
          <div className="flex flex-wrap items-center gap-3">
            {methodology && <MethodologyDrawer content={methodology} href={methodologyHref} plain={fanNotes} fan />}
            {csvRows && csvRows.length > 0 && (
              <button
                type="button"
                onClick={() => downloadCsv(csvFilename ?? `${title.toLowerCase().replace(/\s+/g, '-')}.csv`, csvRows)}
                className="inline-flex h-10 items-center rounded-lg px-3 text-[13px] font-medium text-muted transition-colors hover:text-[rgb(var(--color-text))]"
              >
                Download the data (CSV)
              </button>
            )}
          </div>
          {provenance && (
            <InfoDisclosure label="Data details">
              <ProvenanceFooter meta={provenance} />
            </InfoDisclosure>
          )}
        </footer>
      </div>
    )
  }

  return (
    <div className={`${wide ? 'max-w-7xl' : 'max-w-5xl'} mx-auto px-4 py-6 sm:px-6 sm:py-10 flex flex-col gap-6`}>
      {/* Header */}
      <div className="flex flex-col gap-1">
        <div className="mb-1 flex flex-wrap items-center gap-2">
          <span className="ml-auto flex items-center gap-2">
            {assistantEnabled() && (
              <button
                type="button"
                className={headerBtn}
                onClick={() => openAssistant(`${shownTitle}: what does this show, and how far should I trust it?`)}
              >
                Ask about this
              </button>
            )}
            <button type="button" className={headerBtn} onClick={copyLink} aria-live="polite">
              {copied ? 'Copied' : 'Copy link'}
            </button>
          </span>
        </div>
        <h1 className="text-2xl font-bold tracking-tight">{shownTitle}</h1>
        <p className="text-muted text-sm leading-relaxed max-w-2xl">{shownHook}</p>
        {badges && badges.length > 0 && <AudienceTabs key={mode} badges={badges} mode={mode} />}
      </div>

      {/* Chart slot */}
      <DataBoundary isLoading={isLoading ?? false} error={error ?? null} isEmpty={isEmpty}>
        {children}
      </DataBoundary>

      {/* Footer: methodology + provenance + CSV */}
      <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-border">
        <div className="flex flex-wrap items-center gap-4">
          {methodology && (
            <MethodologyDrawer content={methodology} href={methodologyHref} prominent={engineer} />
          )}
          {provenance && <ProvenanceFooter meta={provenance} prominent={engineer} />}
        </div>

        {csvRows && csvRows.length > 0 && (
          <button
            onClick={() => downloadCsv(csvFilename ?? `${title.toLowerCase().replace(/\s+/g, '-')}.csv`, csvRows)}
            className="text-xs px-3 py-1.5 rounded border border-border text-muted hover:text-[rgb(var(--color-text))] hover:border-accent transition-colors"
          >
            Export CSV
          </button>
        )}
      </div>
    </div>
  )
}
