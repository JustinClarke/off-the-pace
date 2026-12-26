// @vitest-environment node
import fs from 'node:fs'
import http from 'node:http'
import type { AddressInfo } from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { API, emptyDoc, MAX_BYTES, type StudioDoc, type StudioNote } from '../src/features/replay/studio/schema'
import { handle, mayUse, readNotes, replayStudio, writeNotes } from './replay-studio-plugin'

const ID = '2000_1'
const note = (id: string, p: Partial<StudioNote> = {}): StudioNote => ({ id, t: 10, tEnd: 20, lap: 1, kind: 'note', title: `Test ${id}`, body: '', drivers: ['AAA'], importance: 3, origin: 'curated', ...p })
const doc = (...notes: StudioNote[]): StudioDoc => ({ ...emptyDoc(ID), notes })

let root: string
let server: http.Server
let base: string
const file = () => path.join(root, 'src/features/replay/content', `${ID}.json`)
const kept = () => path.join(root, '.replay-studio.local')

beforeEach(async () => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-'))
  server = http.createServer((q, s) => void handle(root, q, s))
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
})
afterEach(() => { server.close(); fs.rmSync(root, { recursive: true, force: true }) })

const put = (body: unknown, headers: Record<string, string> = {}, id = ID) =>
  fetch(`${base}${API}${id}`, { method: 'PUT', headers: { origin: base, 'content-type': 'application/json', ...headers }, body: typeof body === 'string' ? body : JSON.stringify(body) })

describe('saving', () => {
  it('writes readable, stable JSON and gives back the revision', async () => {
    const res = await put({ baseRev: null, doc: doc(note('b', { t: 15 }), note('a')) })
    expect(res.status).toBe(200)
    const text = fs.readFileSync(file(), 'utf8')
    expect(text.endsWith('}\n')).toBe(true)
    expect(text).toContain('\n  "notes": [\n')
    expect((JSON.parse(text) as StudioDoc).notes.map((n) => n.id)).toEqual(['a', 'b'])
    expect(((await res.json()) as { rev: string }).rev).toBe(readNotes(root, ID).rev)
    // The same content in another key order is the same file.
    const shuffled = Object.fromEntries(Object.entries(note('a')).reverse()) as unknown as StudioNote
    const again = writeNotes(root, ID, readNotes(root, ID).rev, doc(shuffled, note('b', { t: 15 })))
    expect(again.ok && fs.readFileSync(file(), 'utf8') === text).toBe(true)
  })
  it('refuses a stale revision and sends back what is there', async () => {
    await put({ baseRev: null, doc: doc(note('a')) })
    const res = await put({ baseRev: null, doc: doc(note('b')) })
    expect(res.status).toBe(409)
    expect(((await res.json()) as { doc: StudioDoc }).doc.notes[0].id).toBe('a')
    expect(readNotes(root, ID).doc!.notes).toHaveLength(1)
  })
  it('keeps the previous version and leaves no temporary file', async () => {
    const one = writeNotes(root, ID, null, doc(note('a')))
    writeNotes(root, ID, one.ok ? one.rev : null, doc(note('b')))
    expect(fs.readFileSync(path.join(kept(), `${ID}.previous.json`), 'utf8')).toContain('Test a')
    expect([...fs.readdirSync(kept()), ...fs.readdirSync(path.dirname(file()))].filter((f) => f.endsWith('.tmp'))).toEqual([])
  })
  it('saves an empty journey only while it is a draft', async () => {
    const trip = (p: object) => ({ ...doc(), journeys: [{ id: 'j', title: 'Test j', hook: '', driver: null, kind: 'story', steps: [], origin: 'curated', ...p }] })
    expect((await put({ baseRev: null, doc: trip({}) })).status).toBe(400)
    expect(fs.existsSync(file())).toBe(false)
    expect((await put({ baseRev: null, doc: trip({ draft: true }) })).status).toBe(200)
    expect(readNotes(root, ID).doc!.journeys).toMatchObject([{ draft: true, steps: [] }])
  })
  it('will not replace a damaged file unless asked, and then keeps it', () => {
    fs.mkdirSync(path.dirname(file()), { recursive: true })
    fs.writeFileSync(file(), '{ broken')
    const { rev, problem } = readNotes(root, ID)
    expect(problem).toBeDefined()
    expect(writeNotes(root, ID, rev, doc(note('a'))).ok).toBe(false)
    expect(fs.readFileSync(file(), 'utf8')).toBe('{ broken')
    expect(writeNotes(root, ID, rev, doc(note('a')), true).ok).toBe(true)
    expect(fs.readdirSync(kept()).some((f) => f.includes('damaged'))).toBe(true)
  })
})

describe('refusing', () => {
  it.each(['..%2f..%2fpackage', '../../package', '2000_1/../x', '2000_123', '2000_1.json', ''])('the race id "%s"', async (id) => {
    const res = await new Promise<number>((done) => http.request(`${base}`, { path: `${API}${id}`, method: 'GET' }, (r) => { r.resume(); done(r.statusCode!) }).end())
    expect(res).toBe(400)
  })
  it.each([
    ['an unknown field', { extra: 1 }], ['another origin', { origin: 'data' }], ['a script link', { source: 'javascript:alert(1)' }], ['an end before the start', { tEnd: 1 }],
    ['no title', { title: ' ' }], ['a bad kind', { kind: 'constructor' }], ['a time that is not a number', { t: null }], ['a bad id', { id: '../x' }],
  ])('a note with %s', async (_, p) => {
    expect((await put({ baseRev: null, doc: doc({ ...note('a'), ...(p as object) }) })).status).toBe(400)
    expect(fs.existsSync(file())).toBe(false)
  })
  it('a document for another race, two equal ids, junk, and too much', async () => {
    expect((await put({ baseRev: null, doc: doc(note('a')) }, {}, '2000_2')).status).toBe(400)
    expect((await put({ baseRev: null, doc: doc(note('a'), note('a')) })).status).toBe(400)
    expect((await put('{')).status).toBe(400)
    expect((await put('null')).status).toBe(400)
    expect((await put('x'.repeat(MAX_BYTES + 1))).status).toBe(413)
  })
  it('other pages, other machines and disguised hosts', async () => {
    expect((await put({}, { origin: 'http://localhost:9999' })).status).toBe(403)
    expect((await put({}, { 'content-type': 'text/plain' })).status).toBe(415)
    const ask = (headers: Record<string, string>, remoteAddress = '127.0.0.1', method = 'GET') => mayUse({ method, headers, socket: { remoteAddress } })
    expect(ask({ host: 'localhost:5173' })).toBe(true)
    expect(ask({ host: 'localhost:5173' }, '127.0.0.1', 'PUT')).toBe(false)
    expect(ask({ host: 'localhost:5173' }, '192.168.1.9')).toBe(false)
    expect(ask({ host: 'evil.test:5173' })).toBe(false)
    expect(ask({ host: 'localhost:5173', 'sec-fetch-site': 'cross-site' })).toBe(false)
  })
})

it('is part of the dev server only', () => {
  expect(replayStudio().apply).toBe('serve')
})
