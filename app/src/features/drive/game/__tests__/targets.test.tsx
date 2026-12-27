import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { TargetLadder, TargetLine } from '../Targets'

const T = { bronze: 106, silver: 101, gold: 98 }
const text = (e: JSX.Element) => { const d = document.createElement('div'); d.innerHTML = renderToStaticMarkup(e); return d.textContent!.replace(/\u00a0/g, ' ') }

describe('targets on screen', () => {
  it('say in words what is earned and what is next', () => {
    const t = text(<TargetLadder targets={T} bestS={101.62} />)
    expect(t).toContain('Bronze1:46.000Earned')
    expect(t).toContain('Silver1:41.000Not yet')
    expect(t).toContain('Next target1:41.000Silver0.620 s to find')
    expect(t).not.toContain('other driving aids')
  })
  it('mention other aids only when they have earned something else', () => {
    expect(text(<TargetLadder targets={T} bestS={105} otherBestS={97} />)).toContain('Gold earned with other driving aids')
    expect(text(<TargetLadder targets={T} bestS={97} otherBestS={96} />)).not.toContain('other driving aids')
  })
  it('fit in two or three short lines', () => {
    expect(text(<TargetLine targets={T} bestS={101.62} />)).toBe('Next target 1:41.000Silver · 0.620 s to find')
    expect(text(<TargetLine targets={T} bestS={null} />)).toBe('Next target 1:46.000Bronze')
    expect(text(<TargetLine targets={T} bestS={98} won="gold" />)).toBe('Gold earnedNext target 1:37.5000.5 s under your best')
  })
})
