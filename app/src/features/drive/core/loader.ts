// Fetches the time trial files and turns every failure into one of three plain cases.
import { DATA_CDN_BASE } from '@/data/manifest'
import { buildTrack } from '../../replay/onboard/track'
import { streetOf } from './street'
import { DRIVE_SCHEMA, type DriveIndex, type DriveTrackFile, type GhostFile, type LoadedTrack } from './types'

export type DriveErrorKind = 'no-data' | 'offline' | 'bad-data'

export class DriveError extends Error {
  readonly kind: DriveErrorKind
  constructor(kind: DriveErrorKind, message: string) {
    super(message)
    this.name = 'DriveError'
    this.kind = kind
  }
}

/** The dev server always reads the local export, whatever the rest of the app is pointed at. */
export const DRIVE_BASE = `${import.meta.env.DEV ? '' : DATA_CDN_BASE}/data/drive`

const RACE_ID = /^\d{4}_\d{1,2}$/
const CODE = /^[A-Z0-9]{2,4}$/

async function getJson<T extends { schema: number }>(path: string, signal?: AbortSignal): Promise<T> {
  let res: Response
  try {
    res = await fetch(`${DRIVE_BASE}/${path}`, { signal })
  } catch (e) {
    if (signal?.aborted) throw e
    throw new DriveError('offline', `Could not reach ${path}`)
  }
  // Single-page hosts answer a missing file with index.html and status 200.
  const html = res.headers.get('content-type')?.includes('text/html') ?? false
  if (res.status === 404 || res.status === 403 || (res.ok && html)) throw new DriveError('no-data', `${path} does not exist`)
  if (!res.ok) throw new DriveError('offline', `${path} answered ${res.status}`)
  let body: T
  try {
    body = (await res.json()) as T
  } catch (e) {
    if (signal?.aborted) throw e
    throw new DriveError('bad-data', `${path} is not valid JSON`)
  }
  if (body?.schema !== DRIVE_SCHEMA) throw new DriveError('bad-data', `${path} has schema ${body?.schema}, expected ${DRIVE_SCHEMA}`)
  return body
}

const need = (ok: boolean, what: string) => {
  if (!ok) throw new DriveError('bad-data', what)
}

export async function loadDriveIndex(signal?: AbortSignal): Promise<DriveIndex> {
  const index = await getJson<DriveIndex>('index.json', signal)
  need(Array.isArray(index.tracks), 'index.json has no tracks')
  if (!index.tracks.length) throw new DriveError('no-data', 'index.json lists no tracks')
  return index
}

export async function loadDriveTrack(raceId: string, signal?: AbortSignal): Promise<LoadedTrack> {
  if (!RACE_ID.test(raceId)) throw new DriveError('no-data', `"${raceId}" is not a race id`)
  const file = await getJson<DriveTrackFile>(`${raceId}/track.json`, signal)
  const points = (file.track?.centerline?.length ?? 0) / 3
  need(points >= 16 && file.track.lengthM > 0, 'track.json has no road')
  need(file.widths?.left?.length === points && file.widths.right?.length === points, 'track.json widths do not match its road')
  need(file.ghosts?.length > 0, 'track.json has no rival laps')
  return { file, model: buildTrack(file.track, file.widths, streetOf(raceId)) }
}

export async function loadGhost(raceId: string, driver: string, signal?: AbortSignal): Promise<GhostFile> {
  if (!RACE_ID.test(raceId) || !CODE.test(driver)) throw new DriveError('no-data', `No lap for "${driver}"`)
  const g = await getJson<GhostFile>(`${raceId}/ghost/${driver}.json`, signal)
  const n = g.s?.length ?? 0
  need(g.hz > 0 && g.timeS > 0 && n > 8, `ghost/${driver}.json is empty`)
  need([g.lat, g.v, g.throttle, g.brake, g.gear, g.drs].every((a) => a?.length === n), `ghost/${driver}.json columns differ in length`)
  need((n - 1) / g.hz >= g.timeS - 1e-6, `ghost/${driver}.json stops before the line`)
  return g
}
