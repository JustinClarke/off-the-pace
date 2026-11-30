// Fan-view hooks. useIsFan is the one switch every page uses to choose its Fan or Engineer body.
// useDriverNames turns 3-letter codes into display names in Fan view (it loads the small driver roster only there).
import { useCallback, useMemo } from 'react'
import { useLocation } from 'react-router-dom'
import { useEffectiveMode } from '../../state/viewMode'
import { useDriverRoster } from '../../data/hooks/useDriverRoster'

export function useIsFan(): boolean {
  const { pathname } = useLocation()
  return useEffectiveMode(pathname) === 'fan'
}

export interface DriverNames {
  /** "VER" -> "Max Verstappen"; falls back to the code while loading or when unknown. */
  full: (code: string) => string
  /** "VER" -> "Verstappen"; falls back to the code. */
  short: (code: string) => string
}

export function useDriverNames(): DriverNames {
  const fan = useIsFan()
  const { data } = useDriverRoster(fan)
  const map = useMemo(() => new Map((data ?? []).map((d) => [d.code, d.display])), [data])
  const full = useCallback((code: string) => map.get(code) ?? code, [map])
  const short = useCallback((code: string) => {
    const name = map.get(code)
    return name ? name.split(' ').slice(-1)[0] : code
  }, [map])
  return { full, short }
}
