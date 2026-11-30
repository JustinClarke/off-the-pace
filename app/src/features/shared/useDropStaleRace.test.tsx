import { describe, it, expect } from 'vitest'
import { act, render } from '@testing-library/react'
import { createMemoryRouter, RouterProvider, useSearchParams } from 'react-router-dom'
import { useDropStaleRace } from './useDropStaleRace'

function Page() {
  const [params, setParams] = useSearchParams()
  useDropStaleRace(Number(params.get('season') ?? 2025), setParams, 'race', ['compound'])
  return null
}

function start(url: string) {
  const router = createMemoryRouter([{ path: '/p', element: <Page /> }], { initialEntries: [url] })
  render(<RouterProvider router={router} />)
  return {
    go: (to: string | number) => act(async () => { await (typeof to === 'number' ? router.navigate(to) : router.navigate(to)) }),
    search: () => router.state.location.search,
  }
}

describe('useDropStaleRace', () => {
  it('keeps a deep link on load', () => {
    expect(start('/p?season=2021&race=2021_5').search()).toBe('?season=2021&race=2021_5')
  })

  it('keeps the race when Back returns to another season together with its race', async () => {
    const p = start('/p?season=2021&race=2021_5&compound=SOFT')
    await p.go('/p')
    await p.go(-1)
    expect(p.search()).toBe('?season=2021&race=2021_5&compound=SOFT')
  })

  it('drops a race left over from the previous season, and what depends on it', async () => {
    const p = start('/p?season=2021&race=2021_5&compound=SOFT')
    await p.go('/p?season=2023&race=2021_5&compound=SOFT')
    expect(p.search()).toBe('?season=2023')
  })
})
