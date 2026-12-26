// Fetches replay files from the CDN (or the local public folder) and turns failures into three plain cases.
import { DATA_CDN_BASE } from '@/data/manifest'
import { CAR_BYTES_PER_SAMPLE, REPLAY_SCHEMA, type PositionsMeta, type RaceData, type ReplayIndex } from './types'

export type ReplayErrorKind = 'not-found' | 'offline' | 'bad-data'

export class ReplayError extends Error {
  readonly kind: ReplayErrorKind
  constructor(kind: ReplayErrorKind, message: string) {
    super(message)
    this.name = 'ReplayError'
    this.kind = kind
  }
}

export const REPLAY_BASE = `${DATA_CDN_BASE}/data/replay`

const isRaceId = (id: string) => /^\d{4}_\d{1,2}$/.test(id)

async function get(path: string, signal?: AbortSignal): Promise<Response> {
  let res: Response
  try {
    res = await fetch(`${REPLAY_BASE}/${path}`, { signal })
  } catch (e) {
    if (signal?.aborted) throw e
    throw new ReplayError('offline', `Could not reach ${path}`)
  }
  // Single-page hosts answer a missing file with index.html and status 200.
  const html = res.headers.get('content-type')?.includes('text/html') ?? false
  if (res.status === 404 || res.status === 403 || (res.ok && html)) throw new ReplayError('not-found', `${path} does not exist`)
  if (!res.ok) throw new ReplayError('offline', `${path} answered ${res.status}`)
  return res
}

async function getJson<T extends { schema: number }>(path: string, signal?: AbortSignal): Promise<T> {
  const res = await get(path, signal)
  let body: T
  try {
    body = (await res.json()) as T
  } catch (e) {
    if (signal?.aborted) throw e
    throw new ReplayError('bad-data', `${path} is not valid JSON`)
  }
  if (body.schema !== REPLAY_SCHEMA) throw new ReplayError('bad-data', `${path} has schema ${body.schema}, expected ${REPLAY_SCHEMA}`)
  return body
}

/** Every race that can be replayed. Holds no results. */
export const loadIndex = (signal?: AbortSignal) => getJson<ReplayIndex>('index.json', signal)

export async function loadRaceData(raceId: string, signal?: AbortSignal): Promise<RaceData> {
  if (!isRaceId(raceId)) throw new ReplayError('not-found', `"${raceId}" is not a race id`)
  return getJson<RaceData>(`${raceId}/race.json`, signal)
}

export const positionBytes = (m: PositionsMeta) => m.drivers.length * m.n * 9

/** race.json and positions.bin: all the page needs before it can show something. */
export async function loadRace(raceId: string, signal?: AbortSignal): Promise<{ race: RaceData; positions: ArrayBuffer }> {
  const race = await loadRaceData(raceId, signal)
  const positions = await (await get(`${raceId}/${race.positions.file}`, signal)).arrayBuffer()
  if (positions.byteLength !== positionBytes(race.positions)) {
    throw new ReplayError('bad-data', `positions are ${positions.byteLength} bytes, expected ${positionBytes(race.positions)}`)
  }
  return { race, positions }
}

export async function loadCarFile(raceId: string, code: string, n: number): Promise<ArrayBuffer> {
  const buf = await (await get(`${raceId}/car/${code}.bin`)).arrayBuffer()
  if (buf.byteLength !== n * CAR_BYTES_PER_SAMPLE) throw new ReplayError('bad-data', `car/${code}.bin has the wrong size`)
  return buf
}
