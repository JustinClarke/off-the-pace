// Dev server only. Reads and writes src/features/replay/content/<raceId>.json for the replay's notes panel (?studio=1).
// It answers this machine only, checks every document, writes atomically and keeps earlier versions in app/.replay-studio.local/
// (ignored by git through "*.local").
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import type { IncomingMessage, ServerResponse } from 'node:http'
import path from 'node:path'
import type { Plugin, ViteDevServer } from 'vite'
import { API, CHANGED, MAX_BYTES, problemWith, RACE_ID, serialise, type StudioDoc } from '../src/features/replay/studio/schema.ts'

const CONTENT = 'src/features/replay/content'
const BACKUPS = '.replay-studio.local'
const KEEP = 60
/** At most one kept version per race in this many minutes, plus the one just before the latest save. */
const EVERY_MIN = 10

export interface FileState { rev: string | null; doc: StudioDoc | null; problem?: string }

const revOf = (text: string) => createHash('sha256').update(text).digest('hex').slice(0, 16)

function readText(file: string): string | null {
  try {
    return fs.readFileSync(file, 'utf8')
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return null
    throw e
  }
}

export function readNotes(root: string, raceId: string): FileState {
  const text = readText(path.join(root, CONTENT, `${raceId}.json`))
  if (text == null) return { rev: null, doc: null }
  const rev = revOf(text)
  try {
    const doc = JSON.parse(text) as StudioDoc
    const problem = problemWith(doc, raceId)
    return problem ? { rev, doc: null, problem } : { rev, doc }
  } catch {
    return { rev, doc: null, problem: 'It is not valid JSON' }
  }
}

function keepOld(dir: string, raceId: string, text: string, damaged: boolean, now: Date) {
  fs.mkdirSync(dir, { recursive: true })
  fs.writeFileSync(path.join(dir, `${raceId}.previous.json`), text)
  const slot = new Date(Math.floor(now.getTime() / (EVERY_MIN * 60_000)) * EVERY_MIN * 60_000).toISOString().slice(0, 16).replace(/[:T]/g, '-')
  const kept = path.join(dir, damaged ? `${raceId}.damaged-${now.getTime()}.json` : `${raceId}.${slot}.json`)
  if (!fs.existsSync(kept)) fs.writeFileSync(kept, text)
  const old = fs.readdirSync(dir).filter((f) => f.startsWith(`${raceId}.2`)).sort()
  for (const f of old.slice(0, Math.max(0, old.length - KEEP))) fs.rmSync(path.join(dir, f))
}

/** Everything here is synchronous, so two requests can never interleave between the check and the rename. */
export function writeNotes(root: string, raceId: string, baseRev: string | null, doc: StudioDoc, setAside = false, now = new Date()): { ok: true; rev: string } | { ok: false; now: FileState } {
  const file = path.join(root, CONTENT, `${raceId}.json`)
  const dir = path.join(root, BACKUPS)
  const state = readNotes(root, raceId)
  if (state.rev !== baseRev || (state.problem && !setAside)) return { ok: false, now: state }
  const text = serialise(doc)
  const rev = revOf(text)
  if (rev === state.rev) return { ok: true, rev }
  const old = readText(file)
  if (old != null) keepOld(dir, raceId, old, state.problem != null, now)
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.mkdirSync(dir, { recursive: true })
  const temp = path.join(dir, `${raceId}.${process.pid}.tmp`)
  const fd = fs.openSync(temp, 'w')
  try {
    fs.writeFileSync(fd, text)
    fs.fsyncSync(fd)
  } finally {
    fs.closeSync(fd)
  }
  fs.renameSync(temp, file)
  return { ok: true, rev }
}

const LOCAL_HOST = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/
const LOCAL_ADDRESS = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1'])

/** Same page, same machine. The Host check also stops a foreign site whose name points at 127.0.0.1. */
export function mayUse(req: Pick<IncomingMessage, 'method' | 'headers'> & { socket: { remoteAddress?: string } }): boolean {
  const { host = '', origin } = req.headers
  if (!LOCAL_HOST.test(host) || !LOCAL_ADDRESS.has(req.socket.remoteAddress ?? '')) return false
  const site = req.headers['sec-fetch-site']
  if (site !== undefined && site !== 'same-origin') return false
  if (origin !== undefined) return origin === `http://${host}` || origin === `https://${host}`
  return req.method === 'GET'
}

class TooBig extends Error {}
async function readBody(req: IncomingMessage): Promise<string> {
  const parts: Buffer[] = []
  let size = 0
  for await (const part of req) {
    size += (part as Buffer).length
    if (size > MAX_BYTES) throw new TooBig()
    parts.push(part as Buffer)
  }
  return Buffer.concat(parts).toString('utf8')
}

export async function handle(root: string, req: IncomingMessage, res: ServerResponse, onWrite: (file: string) => void = () => {}): Promise<void> {
  const answer = (status: number, body: unknown) => {
    res.statusCode = status
    res.setHeader('Content-Type', 'application/json')
    res.setHeader('Cache-Control', 'no-store')
    res.end(JSON.stringify(body))
  }
  if (!mayUse(req)) return answer(403, { problem: 'Only this page, on this computer, may use the notes' })
  // The raw path, undecoded: "%2e%2e" and friends simply fail the pattern.
  const raceId = (req.url ?? '').split('?')[0].slice(API.length)
  if (!RACE_ID.test(raceId)) return answer(400, { problem: 'That is not a race id' })
  try {
    if (req.method === 'GET') return answer(200, readNotes(root, raceId))
    if (req.method !== 'PUT') return answer(405, { problem: 'Only GET and PUT work here' })
    if (!req.headers['content-type']?.startsWith('application/json')) return answer(415, { problem: 'Send JSON' })
    if (Number(req.headers['content-length']) > MAX_BYTES) {
      req.resume()
      return answer(413, { problem: 'The notes are too long to save' })
    }
    let body: { baseRev?: unknown; doc?: unknown; setAside?: unknown } | null
    try {
      body = JSON.parse(await readBody(req)) as typeof body
    } catch (e) {
      if (e instanceof TooBig) {
        res.setHeader('Connection', 'close')
        return answer(413, { problem: 'The notes are too long to save' })
      }
      return answer(400, { problem: 'That is not valid JSON' })
    }
    if (body === null || typeof body !== 'object' || (body.baseRev !== null && typeof body.baseRev !== 'string')) return answer(400, { problem: 'The request is incomplete' })
    const problem = problemWith(body.doc, raceId)
    if (problem) return answer(400, { problem })
    const done = writeNotes(root, raceId, body.baseRev, body.doc as StudioDoc, body.setAside === true)
    if (!done.ok) return answer(409, done.now)
    onWrite(path.join(root, CONTENT, `${raceId}.json`))
    return answer(200, { rev: done.rev })
  } catch (e) {
    return answer(500, { problem: `The file could not be written: ${e instanceof Error ? e.message : String(e)}` })
  }
}

export function replayStudio(): Plugin {
  let root = ''
  let content = ''
  const posix = (f: string) => f.split(path.sep).join('/')
  const raceOf = (file: string) => {
    const f = posix(file)
    if (!f.startsWith(`${content}/`) || !f.endsWith('.json')) return null
    const id = f.slice(content.length + 1, -5)
    return RACE_ID.test(id) ? id : null
  }
  /** Forget what Vite served for this file and for the module that lists the folder, so the next page load is fresh. */
  const forget = (server: ViteDevServer, file: string) => {
    for (const env of Object.values(server.environments)) {
      const loader = path.join(root, 'src/features/replay/core/content.ts')
      for (const f of [file, loader]) for (const m of env.moduleGraph.getModulesByFile(posix(f)) ?? []) env.moduleGraph.invalidateModule(m)
    }
  }
  return {
    name: 'replay-studio',
    apply: 'serve',
    configResolved(config) {
      root = config.root
      content = posix(path.join(root, CONTENT))
    },
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        if (!req.url?.startsWith(API)) return next()
        void handle(root, req, res, (file) => forget(server, file))
      })
    },
    // A saved note must not reload the page under a running replay. The panel is told instead and merges.
    hotUpdate: {
      order: 'post',
      handler({ file, server, modules }) {
        const raceId = raceOf(file)
        if (!raceId) return
        for (const m of modules) this.environment.moduleGraph.invalidateModule(m)
        forget(server, file)
        if (this.environment.name === 'client') this.environment.hot.send(CHANGED, { raceId, rev: readNotes(root, raceId).rev })
        return []
      },
    },
  }
}
