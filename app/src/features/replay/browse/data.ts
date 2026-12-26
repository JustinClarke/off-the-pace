// React hooks over the shared replay loader. Each file is fetched once per visit; a failure can be retried.
import { useCallback, useEffect, useState } from 'react'
import { loadNotes, mergeNotes } from '../core/content'
import { loadIndex, loadRaceData, ReplayError } from '../core/loader'
import type { RaceData, RaceIndexEntry } from '../core/types'

export type Loadable<T> =
  | { state: 'loading' }
  | { state: 'ready'; data: T }
  | { state: 'missing' }
  | { state: 'failed' }

const cache = new Map<string, Promise<unknown>>()

function once<T>(key: string, load: () => Promise<T>): Promise<T> {
  let p = cache.get(key) as Promise<T> | undefined
  if (!p) {
    p = load()
    cache.set(key, p)
    p.catch(() => cache.delete(key))
  }
  return p
}

const getIndex = () => once('index', async () => (await loadIndex()).races)
const getRace = (raceId: string) =>
  once(raceId, async () => mergeNotes(await loadRaceData(raceId), await loadNotes(raceId)))

/** Start fetching a race while the pointer is still on its tile. */
export function prefetchRace(raceId: string): void {
  getRace(raceId).catch(() => undefined)
}

/** Tests only. */
export function clearReplayCache(): void { cache.clear() }

function useLoad<T>(key: string, load: () => Promise<T>): Loadable<T> & { retry: () => void } {
  const [result, setResult] = useState<{ key: string; value: Loadable<T> } | null>(null)
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    let live = true
    load().then(
      (data) => live && setResult({ key, value: { state: 'ready', data } }),
      (e: unknown) => {
        const missing = e instanceof ReplayError && e.kind === 'not-found'
        if (live) setResult({ key, value: { state: missing ? 'missing' : 'failed' } })
      },
    )
    return () => { live = false }
    // `load` is identified by `key`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, attempt])
  const retry = useCallback(() => { setResult(null); setAttempt((n) => n + 1) }, [])
  const value: Loadable<T> = result?.key === key ? result.value : { state: 'loading' }
  return { ...value, retry }
}

export const useRaceIndex = (): Loadable<RaceIndexEntry[]> & { retry: () => void } => useLoad('index', getIndex)
export const useRace = (raceId: string): Loadable<RaceData> & { retry: () => void } => useLoad(raceId, () => getRace(raceId))
