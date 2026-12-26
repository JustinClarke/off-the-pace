// Small pieces both pages share, and the one place their styles are loaded.
import type { ReactNode } from 'react'
import '../core/theme.css'
import './browse.css'
import type { RaceTag } from './races'

/** Sits inside an .rp-b-dots line, which draws the separators. */
export function Tags({ tags }: { tags: RaceTag[] }) {
  return <>{tags.map((t) => <span key={t.kind} className="rp-b-tag" data-kind={t.kind}>{t.label}</span>)}</>
}

export function Message({ title, children, action }: { title: string; children: ReactNode; action?: ReactNode }) {
  return (
    <div className="rp-b-message" role="status">
      <p className="rp-b-message-title">{title}</p>
      <p>{children}</p>
      {action}
    </div>
  )
}
