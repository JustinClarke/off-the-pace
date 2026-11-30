// Drops a page's race from the URL when the season moves away from it. A race id starts with its season (2024_8), so
// a race that already belongs to the new season is kept: that is what Back, or any link naming both, arrives with.
import { useEffect, useRef } from 'react'
import type { SetURLSearchParams } from 'react-router-dom'

export function useDropStaleRace(
  season: number,
  setSearchParams: SetURLSearchParams,
  /** The URL key this page reads its race from. */
  raceKey: 'race' | 'race_id' = 'race',
  /** Keys that only make sense for the dropped race, removed with it. */
  alsoDrop: string[] = [],
) {
  // Acts on a change only, never on mount, so a deep link survives load (AX-03).
  const prevSeason = useRef(season)
  useEffect(() => {
    if (prevSeason.current === season) return
    prevSeason.current = season
    setSearchParams(p => {
      if (!p.get(raceKey)?.startsWith(`${season}_`)) [raceKey, ...alsoDrop].forEach(k => p.delete(k))
      return p
    }, { replace: true })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [season])
}
