import { describe, it, expect } from 'vitest'
import { renderHook, act, waitFor } from '@testing-library/react'
import { useChat, classifyError, ERROR_TEXT, TurnstileFailure } from './useChat'
import { EndpointError } from '../core/modelClient'
import { answer, cannedFetch, fakeRuntime } from './testKit'
import { WITHHELD_ANSWER } from '../core/support'
import { PIT_SENTENCE } from '../cards/heldReason'

function setup(replies: Parameters<typeof cannedFetch>[0], extra: Partial<Parameters<typeof useChat>[0]> = {}) {
  const f = cannedFetch(replies)
  const hook = renderHook(() =>
    useChat({ endpoint: 'http://worker.test/v1/chat', loadRuntime: async () => fakeRuntime('cat-9'), fetchImpl: f.fetch, ...extra }),
  )
  return { ...hook, f }
}

async function ask(h: ReturnType<typeof setup>, q = 'who was faster?') {
  await act(async () => {
    await h.result.current.send(q)
  })
  await waitFor(() => expect(h.result.current.busy).toBe(false))
  return h.result.current.turns.at(-1)!
}

describe('useChat', () => {
  it('200: a checked answer, with the catalogue version header and no ticket on round 1', async () => {
    const h = setup([answer('I have no data for that.')])
    const t = await ask(h)
    expect(t.status).toBe('done')
    expect(t.result?.answer).toBe('I have no data for that.')
    expect(t.result?.withheld).toBeNull()
    expect(h.f.calls[0].headers['X-Catalogue-Version']).toBe('cat-9')
    expect(h.f.calls[0].headers['X-Question-Ticket']).toBeUndefined()
    expect(t.steps.length).toBeGreaterThan(1)
  })

  it('a tool round carries the ticket from the first response into the next request', async () => {
    const toolReply = { body: { message: { role: 'assistant', content: null, tool_calls: [{ id: 'c1', type: 'function', function: { name: 'list_values', arguments: JSON.stringify({ domain: 'driver', query: 'Checo' }) } }] }, ticket: 'TK1' } }
    const h = setup([toolReply, answer('I could not find that name.', 'TK2')])
    const t = await ask(h)
    expect(t.status).toBe('done')
    expect(h.f.calls).toHaveLength(2)
    expect(h.f.calls[1].headers['X-Question-Ticket']).toBe('TK1')
    expect(t.steps.some((s) => s.startsWith('Looking up names'))).toBe(true)
  })

  it('sends the Turnstile token on round 1 only', async () => {
    const toolReply = { body: { message: { role: 'assistant', content: null, tool_calls: [{ id: 'c1', type: 'function', function: { name: 'list_values', arguments: JSON.stringify({ domain: 'driver', query: 'x' }) } }] }, ticket: 'TK1' } }
    const h = setup([toolReply, answer('ok')], { getTurnstileToken: async () => 'tok-1' })
    await ask(h)
    expect(h.f.calls[0].headers['X-Turnstile-Token']).toBe('tok-1')
    expect(h.f.calls[1].headers['X-Turnstile-Token']).toBeUndefined()
  })

  it.each([
    [409, { error: 'app_updated' }, 'updated'],
    [429, { error: 'visitor_limit', message: 'daily question limit reached' }, 'limit'],
    [429, { error: 'round_limit' }, 'rounds'],
    [503, { error: 'paused', message: 'x' }, 'paused'],
    [403, { error: 'abuse_check_failed' }, 'abuse'],
    [502, { error: 'upstream_error' }, 'upstream'],
  ])('HTTP %i %j -> %s', async (status, body, kind) => {
    const h = setup([{ status, body }])
    const t = await ask(h)
    expect(t.status).toBe('error')
    expect(t.error?.kind).toBe(kind)
    expect(t.error?.text).toBe(ERROR_TEXT[kind as keyof typeof ERROR_TEXT])
  })

  it('a withheld answer adds nothing to the history: the next request carries none of it', async () => {
    const invented = 'Verstappen ran a three-stop race on soft, medium and hard tyres, pitting on laps 14, 29 and 44.'
    const h = setup([answer(invented), answer(invented), answer('Which race do you mean?')])
    const t1 = await ask(h, 'what was max verstappens pit strategy for Bahrain 2024')
    expect(t1.result?.withheld).not.toBeNull()
    expect(t1.result?.answer).toBe(WITHHELD_ANSWER)
    expect(JSON.stringify(t1)).not.toMatch(/three-stop|medium|soft|laps 14/i)
    await ask(h, 'try again please?')
    const sent = h.f.calls.at(-1)!.body.messages
    expect(sent).toHaveLength(1)
    expect(JSON.stringify(sent)).not.toMatch(/three-stop|couldn|Bahrain/)
  })

  it('a shown answer is sent back as history, and a follow-up may repeat its numbers with no new lookup', async () => {
    const toolReply = { body: { message: { role: 'assistant', content: null, tool_calls: [{ id: 'c1', type: 'function', function: { name: 'get_fact_cards', arguments: JSON.stringify({ kinds: ['driver_race.pit_stops'], scopes: [{ race_id: '2024_1', driver_id: 'VER' }] }) } }] }, ticket: 'TK1' } }
    const first = `Verstappen made 2 stops, on laps 17 and 37, on soft, hard and soft tyres [card driver_race.pit_stops:2024_1:VER]. ${PIT_SENTENCE}`
    const h = setup([toolReply, answer(first, 'TK2'), answer('The second stop was on lap 37.')])
    const t1 = await ask(h, 'How many stops did VER make?')
    expect(t1.result?.withheld).toBeNull()
    const t2 = await ask(h, 'Which lap was the second stop?')
    expect(t2.result?.withheld).toBeNull()
    expect(t2.result?.answer).toBe('The second stop was on lap 37.')
    expect(h.f.calls.at(-1)!.body.messages.map((m) => m.content)).toContain(first)
    expect(t2.sources?.priorCards.map((c) => c.id)).toEqual(['driver_race.pit_stops:2024_1:VER'])
  })

  it('network error -> network message; a later question still works', async () => {
    const h = setup([() => { throw new TypeError('Failed to fetch') }, answer('fine')])
    const t1 = await ask(h)
    expect(t1.error?.kind).toBe('network')
    const t2 = await ask(h, 'again')
    expect(t2.status).toBe('done')
  })

  it('a runtime that cannot load -> data message; no Worker call is made', async () => {
    const f = cannedFetch([answer('x')])
    const h = renderHook(() => useChat({ endpoint: 'http://worker.test/v1/chat', loadRuntime: async () => { throw new Error('boom') }, fetchImpl: f.fetch }))
    await act(async () => { await h.result.current.send('q') })
    expect(h.result.current.turns[0].error?.kind).toBe('data')
    expect(f.calls).toHaveLength(0)
  })

  it('no endpoint configured -> unconfigured, nothing loaded or fetched', async () => {
    let loaded = false
    const f = cannedFetch([answer('x')])
    const h = renderHook(() => useChat({ endpoint: '', loadRuntime: async () => { loaded = true; return fakeRuntime() }, fetchImpl: f.fetch }))
    await act(async () => { await h.result.current.send('q') })
    expect(h.result.current.turns[0].error?.kind).toBe('unconfigured')
    expect(loaded).toBe(false)
    expect(f.calls).toHaveLength(0)
  })

  it('classifyError maps Turnstile failure to abuse', () => {
    expect(classifyError(new TurnstileFailure('x'))).toBe('abuse')
    expect(classifyError(new EndpointError(500, 'x'))).toBe('upstream')
  })
})
