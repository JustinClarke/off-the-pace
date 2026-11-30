// Shown on every page: the published data is an older export, so no page may be read as current.
import { useProvenance } from '../../data/provenance'
import { exportDate } from './exportDate'

export default function DataAgeNotice() {
  const date = exportDate(useProvenance().generatedAt)
  return (
    <div role="note" aria-label="Data age" className="shrink-0 border-b border-amber-500/40 bg-amber-500/10 px-4 py-1.5 text-xs leading-snug text-[rgb(var(--color-text))]">
      <strong className="font-semibold">This data is not current.</strong>{' '}
      {date ? `It was exported on ${date} and does not include later source data.` : 'It does not include the latest source data.'}
    </div>
  )
}
