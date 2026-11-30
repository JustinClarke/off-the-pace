// The Fan home page's headline numbers, read from the manifest's pre-built stats block. A number the manifest does
// not carry is left out: there are no fallback figures.
import type { DataManifest } from '../../data/manifest'
import type { Stat } from '../../ui/fan/StatTiles'
import { fmtCount, isNum } from '../../ui/fan/format'

type ManifestStats = NonNullable<DataManifest['stats']>

export function fanHomeStats(stats: Partial<ManifestStats>): Stat[] {
  const out: Stat[] = []
  if (isNum(stats.total_laps)) out.push({ label: 'Laps analysed', value: fmtCount(stats.total_laps), hint: 'racing laps in the data' })
  if (isNum(stats.total_drivers)) out.push({ label: 'Drivers', value: fmtCount(stats.total_drivers), hint: 'who appear in those laps' })
  if (isNum(stats.total_circuits)) out.push({ label: 'Circuits', value: fmtCount(stats.total_circuits), hint: 'different tracks' })
  if (stats.seasons) {
    const n = stats.seasons_list?.length
    out.push({ label: 'Seasons', value: String(stats.seasons), hint: n ? `${n} years of racing` : 'years covered' })
  }
  return out
}

/** "5 of 5 prediction models beat a simple guess", or null when the manifest does not say. */
export function fanModelLine(stats: Partial<ManifestStats>): string | null {
  const { ml_models: won, ml_models_total: total } = stats
  if (!isNum(won) || !isNum(total) || total <= 0) return null
  return `${won} of ${total} prediction ${total === 1 ? 'model beats' : 'models beat'} a simple guess.`
}
