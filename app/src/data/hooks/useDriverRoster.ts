// Full driver roster for the "Your driver" picker: code, display name and the seasons each drove, read from
// the published assistant_entities table. (useDrivers is capped at 20 rows for the assistant, so a picker
// cannot use it.) Loaded only when `enabled`, so opening a page never starts the engine for this alone.
import { useQuery as useTanstackQuery } from '@tanstack/react-query'
import { loadManifest, getTablePath } from '../manifest'
import { registerParquet } from '../duckdb/register'
import { rawQuery } from './useQuery'

export interface RosterDriver {
  code: string
  display: string
  seasons: number[]
}

function parseSeasons(raw: unknown): number[] {
  try {
    const v = typeof raw === 'string' ? JSON.parse(raw) : raw
    return Array.isArray(v) ? v.map(Number).filter(Number.isFinite) : []
  } catch { return [] }
}

export async function loadDriverRoster(): Promise<RosterDriver[]> {
  const manifest = await loadManifest()
  const path = await getTablePath(manifest, 'assistant_entities')
  await registerParquet('assistant_entities', path)
  const rows = await rawQuery<Record<string, unknown>>(
    "SELECT code, display, seasons FROM assistant_entities WHERE domain = 'driver' ORDER BY display",
  )
  return rows.map((r) => ({ code: String(r.code), display: String(r.display).replace(/\s*\([A-Z]{3}\)$/, ''), seasons: parseSeasons(r.seasons) }))
}

export function useDriverRoster(enabled = true) {
  return useTanstackQuery<RosterDriver[], Error>({
    queryKey: ['driver-roster'],
    queryFn: loadDriverRoster,
    staleTime: Infinity,
    enabled,
  })
}

/** Selected season's grid first (by surname), then everyone else (by name). Pure. */
export function groupRoster(roster: readonly RosterDriver[], season: number, query = ''): { grid: RosterDriver[]; others: RosterDriver[] } {
  const q = query.trim().toLowerCase()
  const match = (d: RosterDriver) => !q || d.code.toLowerCase().includes(q) || d.display.toLowerCase().includes(q)
  const surname = (d: RosterDriver) => d.display.split(' ').slice(-1)[0]
  const byName = (a: RosterDriver, b: RosterDriver) => surname(a).localeCompare(surname(b)) || a.display.localeCompare(b.display)
  const hits = roster.filter(match)
  return {
    grid: hits.filter((d) => d.seasons.includes(season)).sort(byName),
    others: hits.filter((d) => !d.seasons.includes(season)).sort(byName),
  }
}
