// Holds one race's notes. Every change goes to this browser first, then to the file; neither is ever thrown away silently.
import { mergeDocs, sameDoc } from './merge'
import { API, cleanDoc, emptyDoc, problemWith, type StudioDoc } from './schema'

export type SaveState =
  | 'loading'
  | 'saved'
  | 'saving'
  /** The dev server does not answer. The change is in this browser and will be sent again. */
  | 'offline'
  /** The server refused the document. */
  | 'refused'
  /** The file on disk is damaged, so nothing is written over it until the owner says so. */
  | 'damaged'

export interface StoreState {
  doc: StudioDoc
  /** The file has been read, so `doc` is the whole document and not just what was added while it opened. */
  opened: boolean
  save: SaveState
  /** Why, when it is refused or damaged. */
  problem: string | null
  /** Something the owner should know: a merge, a recovery. */
  news: string | null
  /** False when this browser would not keep the safety copy. */
  mirrored: boolean
}

export interface NotesStore {
  get(): StoreState
  subscribe(fn: () => void): () => void
  edit(fn: (d: StudioDoc) => StudioDoc, now?: boolean): void
  /** Send now, without waiting for typing to stop. */
  flush(): void
  /** The file changed on disk. */
  diskChanged(rev: string | null): void
  retryNow(): void
  /** Damaged file: keep it as a backup and write these notes. */
  setAside(): void
  clearNews(): void
  /** The page is going away. */
  parting(): void
  dispose(): void
}

interface Mirror { base: StudioDoc; doc: StudioDoc }
interface Reply { rev: string | null; doc?: StudioDoc | null; problem?: string }

export interface StoreOptions {
  fetch?: typeof fetch
  storage?: Storage | null
  /** Names this tab's safety copy. */
  tab?: string
}

const TYPING_MS = 500
const RETRY_MS = [700, 1500, 3000, 6000, 10_000]
const PREFIX = 'rp-studio:'
const count = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`

export function createStore(raceId: string, o: StoreOptions = {}): NotesStore {
  const send = o.fetch ?? ((...a: Parameters<typeof fetch>) => fetch(...a))
  let storage: Storage | null = null
  try { storage = o.storage === undefined ? localStorage : o.storage } catch { /* blocked: shown as not mirrored */ }
  const key = `${PREFIX}${raceId}:${o.tab ?? Math.random().toString(36).slice(2, 10)}`
  const url = `${API}${raceId}`

  let state: StoreState = { doc: emptyDoc(raceId), opened: false, save: 'loading', problem: null, news: null, mirrored: true }
  const subs = new Set<() => void>()
  const put = (p: Partial<StoreState>) => { state = { ...state, ...p }; subs.forEach((f) => f()) }

  /** The file as this tab last saw it. */
  let base = emptyDoc(raceId)
  let rev: string | null = null
  /** The file as it is now has been read. */
  let loaded = false
  /** It has been read at least once. */
  let opened = false
  let busy = false
  let again = false
  let dead = false
  let tries = 0
  let timer: ReturnType<typeof setTimeout> | undefined
  let due = Infinity
  /** Copies left by tabs that closed or crashed before saving. Removed once their content is in the file. */
  const adopted = new Map<string, string>()

  const dirty = () => !sameDoc(base, state.doc)
  const mirror = () => {
    let ok = storage != null
    try {
      if (dirty()) storage?.setItem(key, JSON.stringify({ base, doc: state.doc } satisfies Mirror))
      else storage?.removeItem(key)
    } catch { ok = false }
    if (ok !== state.mirrored) put({ mirrored: ok })
  }
  /** The earliest request wins: steady typing cannot put a save off for ever. */
  const later = (ms: number) => {
    const at = Date.now() + ms
    if (dead || at >= due) return
    clearTimeout(timer)
    due = at
    timer = setTimeout(() => void sync(), ms)
  }

  const takeIn = (theirs: StudioDoc, r: string | null, tell = true) => {
    const m = mergeDocs(base, state.doc, theirs)
    base = cleanDoc(theirs)
    rev = r
    const bits: string[] = []
    if (m.incoming) bits.push(`The file changed elsewhere. ${count(m.incoming, 'change')} brought in.`)
    if (m.conflicts) bits.push(`${count(m.conflicts, 'entry').replace('entrys', 'entries')} changed in both places. Both versions are kept.`)
    put({ doc: m.doc, ...(tell && bits.length ? { news: bits.join(' ') } : {}) })
    mirror()
  }

  const recover = () => {
    let found = 0
    try {
      for (let i = 0; i < (storage?.length ?? 0); i++) {
        const k = storage!.key(i)!
        if (!k.startsWith(`${PREFIX}${raceId}:`) || k === key) continue
        const raw = storage!.getItem(k)!
        try {
          const m = JSON.parse(raw) as Mirror
          if (problemWith(m.doc, raceId) || problemWith(m.base, raceId)) continue
          const before = state.doc
          const merged = mergeDocs(m.base, m.doc, before)
          adopted.set(k, raw)
          if (!sameDoc(merged.doc, before)) { found++; state = { ...state, doc: merged.doc } }
        } catch { /* not ours to read: leave it where it is */ }
      }
    } catch { /* storage is blocked */ }
    if (found) put({ news: 'Found notes that had not reached the file last time. They are back.' })
  }

  const read = async (res: Response): Promise<Reply> => {
    const type = res.headers.get('content-type') ?? ''
    if (!type.includes('json')) throw new Error('not the studio server')
    return (await res.json()) as Reply
  }

  const settled = () => {
    for (const [k, raw] of adopted) try { if (storage?.getItem(k) === raw) storage.removeItem(k) } catch { /* it will be offered again, which is harmless */ }
    adopted.clear()
  }

  /** One round trip at a time: load if needed, then write if there is anything to write. */
  async function sync(force = false) {
    clearTimeout(timer)
    due = Infinity
    if (busy) { again = true; return }
    busy = true
    again = false
    try {
      if (!loaded) {
        const res = await send(url, { headers: { accept: 'application/json' } })
        const r = await read(res)
        if (!res.ok) { put({ save: 'refused', problem: r.problem ?? 'The server refused' }); return }
        if (dead) return
        if (r.problem && !force) { rev = r.rev; put({ save: 'damaged', problem: r.problem }); return }
        if (r.problem) rev = r.rev
        else takeIn(r.doc ?? emptyDoc(raceId), r.rev, opened)
        loaded = true
        if (!opened) recover()
        opened = true
        put({ opened })
      }
      if (!dirty() && !force) {
        settled()
        mirror()
        tries = 0
        put({ save: 'saved', problem: null })
        return
      }
      const doc = cleanDoc(state.doc)
      const bad = problemWith(doc, raceId)
      if (bad) { put({ save: 'refused', problem: bad }); return }
      mirror()
      put({ save: 'saving' })
      const res = await send(url, {
        method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ baseRev: rev, doc, ...(force ? { setAside: true } : {}) }),
      })
      const r = await read(res)
      if (res.status === 409) {
        if (r.problem) { rev = r.rev; put({ save: 'damaged', problem: r.problem }); return }
        takeIn(r.doc ?? emptyDoc(raceId), r.rev)
        again = true
        return
      }
      if (!res.ok) { put({ save: 'refused', problem: r.problem ?? `The server answered ${res.status}` }); return }
      base = doc
      rev = r.rev
      tries = 0
      settled()
      mirror()
      if (dirty()) again = true
      else put({ save: 'saved', problem: null })
    } catch {
      put({ save: 'offline' })
      later(RETRY_MS[Math.min(tries++, RETRY_MS.length - 1)])
    } finally {
      busy = false
      if (again && !dead) later(0)
    }
  }

  /** Leaving the page: one last try that outlives it. If it fails, the safety copy is picked up next time. */
  const parting = () => {
    if (!dirty()) return
    mirror()
    if (!loaded || busy || state.save === 'damaged' || state.save === 'refused') return
    void send(url, { method: 'PUT', keepalive: true, headers: { 'content-type': 'application/json' }, body: JSON.stringify({ baseRev: rev, doc: cleanDoc(state.doc) }) }).catch(() => {})
  }

  void sync()

  return {
    parting,
    get: () => state,
    subscribe(fn) { subs.add(fn); return () => void subs.delete(fn) },
    edit(fn, now = false) {
      const doc = fn(state.doc)
      if (doc === state.doc) return
      // The safety copy is written before anything else happens.
      state = { ...state, doc }
      mirror()
      const stuck = state.save === 'damaged' || state.save === 'loading'
      put(stuck ? {} : { save: state.save === 'offline' ? 'offline' : 'saving' })
      if (state.save === 'damaged') return
      // While the server is away its own retry timer keeps running.
      if (state.save !== 'offline') later(now ? 0 : TYPING_MS)
    },
    flush() { if (dirty() && state.save !== 'damaged') void sync() },
    diskChanged(r) {
      if (r === rev) return
      loaded = false
      void sync()
    },
    retryNow() { void sync() },
    setAside() { void sync(true) },
    clearNews() { put({ news: null }) },
    dispose() {
      dead = true
      clearTimeout(timer)
      parting()
      subs.clear()
    },
  }
}
