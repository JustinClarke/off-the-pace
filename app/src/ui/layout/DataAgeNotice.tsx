// Shown on every page that reads the published tables: they are an older export, so no page may be read as current.
// The replay pages (/races) read their own files, built separately, so this export date does not describe them.
import { useLocation } from 'react-router-dom'
import { useProvenance } from '../../data/provenance'
import { exportDate } from './exportDate'
import { isReplayPath } from '../../features/replay/path'

export default function DataAgeNotice() {
  const { pathname } = useLocation()
  const date = exportDate(useProvenance().generatedAt)
  if (isReplayPath(pathname)) return null
  return (
    <div role="note" aria-label="Data age" className="shrink-0 border-b border-amber-500/40 bg-amber-500/10 px-4 py-1.5 text-xs leading-snug text-[rgb(var(--color-text))]">
      <strong className="font-semibold">This data is not current.</strong>{' '}
      {date ? `It was exported on ${date} and does not include later source data.` : 'It does not include the latest source data.'}
    </div>
  )
}
