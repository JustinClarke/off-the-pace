import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mergeDocs } from '../merge'
import { emptyDoc, type StudioDoc, type StudioNote } from '../schema'
import { createStore, type NotesStore } from '../store'

const ID = '2000_1'
const note = (id: string, title = `Test ${id}`): StudioNote => ({ id, t: 10, tEnd: 20, lap: 1, kind: 'note', title, body: '', drivers: ['AAA'], importance: 3, origin: 'curated' })
const add = (n: StudioNote) => (d: StudioDoc) => ({ ...d, notes: [...d.notes, n] })

/** A stand-in for the dev server, with the same rule: a write needs the current revision. */
function fakeServer() {
  const s = {
    doc: null as StudioDoc | null, rev: null as string | null, up: true, problem: undefined as string | undefined, puts: 0, loseReply: false,
    set(doc: StudioDoc) { s.doc = doc; s.rev = `r${Math.random()}` },
    fetch: (async (_url: string, init?: RequestInit) => {
      if (!s.up) throw new TypeError('down')
      const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
      if (init?.method !== 'PUT') return reply(200, { rev: s.rev, doc: s.problem ? null : s.doc, problem: s.problem })
      s.puts++
      const b = JSON.parse(init.body as string) as { baseRev: string | null; doc: StudioDoc; setAside?: boolean }
      if (b.baseRev !== s.rev || (s.problem && !b.setAside)) return reply(409, { rev: s.rev, doc: s.problem ? null : s.doc, problem: s.problem })
      s.problem = undefined
      s.set(b.doc)
      if (s.loseReply) { s.loseReply = false; throw new TypeError('cut off') }
      return reply(200, { rev: s.rev })
    }) as unknown as typeof fetch,
  }
  return s
}

let server: ReturnType<typeof fakeServer>
const open: NotesStore[] = []
const start = (tab: string) => { const s = createStore(ID, { fetch: server.fetch, storage: localStorage, tab }); open.push(s); return s }
const run = (ms = 1000) => vi.advanceTimersByTimeAsync(ms)
const titles = () => server.doc?.notes.map((n) => n.title).sort()

beforeEach(() => { vi.useFakeTimers(); localStorage.clear(); server = fakeServer() })
afterEach(() => { open.splice(0).forEach((s) => s.dispose()); vi.useRealTimers() })

describe('notes store', () => {
  it('writes the safety copy before the server hears of it, and clears it once saved', async () => {
    const s = start('a')
    await run()
    s.edit(add(note('a')), true)
    expect(localStorage.getItem(`rp-studio:${ID}:a`)).toContain('Test a')
    expect(s.get().save).toBe('saving')
    await run()
    expect(s.get().save).toBe('saved')
    expect(titles()).toEqual(['Test a'])
    expect(localStorage.length).toBe(0)
  })
  it('says so when the server is away, then saves by itself', async () => {
    const s = start('a')
    await run()
    server.up = false
    s.edit(add(note('a')), true)
    await run()
    expect(s.get().save).toBe('offline')
    s.edit(add(note('b')), true)
    server.up = true
    await run(12_000)
    expect(s.get().save).toBe('saved')
    expect(titles()).toEqual(['Test a', 'Test b'])
  })
  it('keeps a pin made before the file has opened', async () => {
    server.set({ ...emptyDoc(ID), notes: [note('old')] })
    const s = start('a')
    s.edit(add(note('new')), true)
    await run()
    expect(titles()).toEqual(['Test new', 'Test old'])
    expect(s.get().news).toBeNull()
  })
  it('says it is open only once the file has been read', async () => {
    server.up = false
    const s = start('a')
    s.edit(add(note('new')), true)
    await run()
    expect(s.get().opened).toBe(false)
    server.up = true
    await run(5000)
    expect(s.get().opened).toBe(true)
  })
  it('picks up what a closed tab never saved', async () => {
    const a = start('a')
    await run()
    server.up = false
    a.edit(add(note('a')), true)
    a.dispose()
    server.up = true
    const b = start('b')
    await run()
    expect(titles()).toEqual(['Test a'])
    expect(b.get().news).toMatch(/They are back/)
    expect(localStorage.length).toBe(0)
  })
  it('merges with another tab and tells the owner', async () => {
    const [a, b] = [start('a'), start('b')]
    await run()
    a.edit(add(note('a')), true)
    b.edit(add(note('b')), true)
    await run()
    expect(titles()).toEqual(['Test a', 'Test b'])
    a.diskChanged(server.rev)
    await run()
    expect(a.get().doc.notes).toHaveLength(2)
    expect([a, b].some((s) => s.get().news?.includes('brought in'))).toBe(true)
  })
  it('does not duplicate when the reply to a save is lost', async () => {
    const s = start('a')
    await run()
    server.loseReply = true
    s.edit(add(note('a')), true)
    await run(5000)
    expect(titles()).toEqual(['Test a'])
    expect(s.get()).toMatchObject({ save: 'saved', news: null })
  })
  it('never writes over a damaged file until told to', async () => {
    const s = start('a')
    await run()
    server.set(emptyDoc(ID))
    server.problem = 'It is not valid JSON'
    s.edit(add(note('a')), true)
    await run(20_000)
    expect(s.get().save).toBe('damaged')
    expect(server.problem).toBeDefined()
    s.setAside()
    await run()
    expect(s.get().save).toBe('saved')
    expect(titles()).toEqual(['Test a'])
  })
  it('saves during steady typing instead of waiting for a pause', async () => {
    const s = start('a')
    await run()
    s.edit(add(note('a', 'T')))
    for (let i = 0; i < 20; i++) { s.edit((d) => ({ ...d, notes: [note('a', `T${i}`)] })); await run(100) }
    expect(server.puts).toBeGreaterThan(1)
  })
  it('works with no storage, and admits it', async () => {
    const s = createStore(ID, { fetch: server.fetch, storage: null })
    open.push(s)
    await run()
    s.edit(add(note('a')), true)
    expect(s.get().mirrored).toBe(false)
    await run()
    expect(titles()).toEqual(['Test a'])
  })
})

it('recovery is safe to repeat', () => {
  const d = { ...emptyDoc(ID), notes: [note('a')] }
  expect(mergeDocs(emptyDoc(ID), d, d).doc.notes).toHaveLength(1)
})
