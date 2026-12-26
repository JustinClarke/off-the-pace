// Something is missing or broken: say what, and offer the way on. Works from the pad like every other menu.
import { useRef } from 'react'
import type { InputSource } from '../core/types'
import { useMenu } from './useMenu'

export function Trouble({ input, title, text, leave = 'Go back', onRetry, onLeave }: { input: InputSource | null; title: string; text: string; leave?: string; onRetry?: () => void; onLeave: () => void }) {
  const root = useRef<HTMLDivElement>(null)
  useMenu(root, input, { back: onLeave })
  return (
    <div className="rp-root dr-trouble" role="alert" ref={root}>
      <h1 className="rp-display">{title}</h1>
      <p>{text}</p>
      <div>
        {onRetry && <button type="button" data-nav data-first className="rp-btn rp-solid" onClick={onRetry}>Try again</button>}
        <button type="button" data-nav className="rp-btn rp-line" onClick={onLeave}>{leave}</button>
      </div>
    </div>
  )
}
