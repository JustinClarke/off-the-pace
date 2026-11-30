import { describe, it, expect } from 'vitest'
import { breadcrumbsFor } from './breadcrumbs'

describe('breadcrumbsFor', () => {
  it('home is a single, unlinked crumb', () => {
    expect(breadcrumbsFor('/')).toEqual([{ label: 'Home' }])
  })
  it('a feature page is Home > pillar > page, current page unlinked', () => {
    expect(breadcrumbsFor('/race-craft/race-control')).toEqual([
      { label: 'Home', to: '/' },
      { label: 'Race Craft', to: '/race-craft' },
      { label: 'Race Control Timeline' },
    ])
  })
  it('a pillar index does not repeat itself', () => {
    expect(breadcrumbsFor('/race-craft')).toEqual([{ label: 'Home', to: '/' }, { label: 'Race Craft' }])
  })
  it('a top-level page is Home > page', () => {
    expect(breadcrumbsFor('/how-it-works')).toEqual([{ label: 'Home', to: '/' }, { label: 'How it works' }])
    expect(breadcrumbsFor('/roadmap/')).toEqual([{ label: 'Home', to: '/' }, { label: 'Roadmap' }])
  })
  it('a parameterised route matches its pattern', () => {
    const c = breadcrumbsFor('/races/2024_8')
    expect(c[0]).toEqual({ label: 'Home', to: '/' })
    expect(c.at(-1)?.to).toBeUndefined()
  })
})
