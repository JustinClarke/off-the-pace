// What the player is told, and when. The document is watched from outside the panel, as the player sees it.
import { act, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { makeFixture } from '../../core/__tests__/fixture'
import { createClock } from '../../core/clock'
import { createEngine } from '../../core/engine'
import type { RaceNotes } from '../../core/types'
import { emptyDoc, type StudioDoc } from '../schema'
import StudioPanel from '../StudioPanel'

const { race, positions } = makeFixture()
const engine = createEngine(race, positions)
let file: StudioDoc
let up: boolean

beforeEach(() => {
  vi.useFakeTimers()
  localStorage.clear()
  sessionStorage.clear()
  up = true
  file = { ...emptyDoc(race.raceId), notes: [{ id: 'old', t: 10, tEnd: 20, lap: 1, kind: 'note', title: 'Test old', body: '', drivers: ['AAA'], importance: 3, origin: 'curated' }] }
  vi.stubGlobal('fetch', vi.fn(async (_url: string, init?: RequestInit) => {
    if (!up) throw new TypeError('down')
    if (init?.method === 'PUT') file = (JSON.parse(init.body as string) as { doc: StudioDoc }).doc
    return new Response(JSON.stringify({ rev: JSON.stringify(file), doc: file }), { status: 200, headers: { 'content-type': 'application/json' } })
  }))
})
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals() })

/** Effects run when act() ends, so timers they set need a second go. */
const run = async (ms: number) => { for (const part of [ms, 1]) await act(() => vi.advanceTimersByTimeAsync(part)) }
function open() {
  const told: RaceNotes[] = []
  const clock = createClock({ tStart: race.tStart, tEnd: race.tEnd, t: 60 })
  render(<StudioPanel engine={engine} clock={clock} driver="AAA" onNotes={(n) => told.push(n)} />)
  return { told, clock }
}

describe('onNotes', () => {
  it('sends the document once it has loaded, then once per change, and not while the race runs', async () => {
    const { told, clock } = open()
    await run(50)
    expect(told).toHaveLength(1)
    expect(told[0].notes.map((n) => n.title)).toEqual(['Test old'])
    act(() => clock.play())
    await run(5000)
    act(() => clock.seek(100))
    await run(5000)
    expect(told).toHaveLength(1)
    act(() => clock.pause())
    fireEvent.click(screen.getByRole('button', { name: /Pin this second/ }))
    await run(2000)
    expect(told).toHaveLength(2)
    expect(told[1].notes.filter((n) => n.draft)).toHaveLength(1)
  })
  it('waits for a pause in the typing', async () => {
    const { told } = open()
    await run(50)
    const box = screen.getByRole('textbox', { name: /Name this moment/ })
    for (const value of ['T', 'Te', 'Tes', 'Test']) { fireEvent.change(box, { target: { value } }); await run(100) }
    expect(told).toHaveLength(1)
    await run(1000)
    expect(told).toHaveLength(2)
    expect(told[1].notes.map((n) => n.title)).toContain('Test')
  })
  it('says nothing while the file cannot be read, so the player keeps the notes it has', async () => {
    up = false
    const { told } = open()
    await run(3000)
    expect(told).toHaveLength(0)
    up = true
    await run(12_000)
    expect(told).toHaveLength(1)
  })
})
