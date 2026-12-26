// Hands the comparison to the 3D view: the same gap, the same paint and the same limits as the map and the traces.
import { hexToRgb, tyreInfo } from '../core/format'
import type { BrakeBand, Versus } from '../onboard/versus'
import { brakeLimitM, brakePoint, type Comparison } from './compare'
import { PALE, roadGain, roadColor } from './road'
import type { Twin } from './twin'

/** Metres each side of the racing line. Cars are 2 m wide, so level cars have clear road between them. */
export const LANE_M = 1.6

/**
 * Where each car begins to brake, corner by corner. A band is as long as the brake light is unsure, so two that would overlap
 * are the two that must not be told apart: they become one, for both.
 */
export function brakeBands(c: Comparison): BrakeBand[] {
  const out: BrakeBand[] = []
  for (const z of c.zones) {
    if (z.pit != null) continue
    const p = brakePoint(c.a, z)
    const q = brakePoint(c.b, z)
    let wp = p == null ? 0 : brakeLimitM(c.a, p) / 2
    let wq = q == null ? 0 : brakeLimitM(c.b, q) / 2
    if (p != null && q != null) {
      // The limit the sentence beside it goes by: the speed of the car that braked first.
      const apart = Math.abs(p - q)
      if (apart < 2 * (p < q ? wp : wq)) {
        out.push({ side: null, fromM: Math.min(p - wp, q - wq), toM: Math.max(p + wp, q + wq) })
        continue
      }
      wp = Math.min(wp, apart / 2)
      wq = Math.min(wq, apart / 2)
    }
    if (p != null) out.push({ side: 0, fromM: p - wp, toM: p + wp })
    if (q != null) out.push({ side: 1, fromM: q - wq, toM: q + wq })
  }
  return out
}

export function sceneOf(c: Comparison, twin: Twin, codes: [string, string], colors: [string, string], season: number, clear: Versus['clear'] = { w: 0, h: 0, foot: () => 0 }): Versus {
  const gain = roadGain(c)
  const color = roadColor(c, colors)
  const car = (k: 0 | 1) => {
    const lap = k ? c.b : c.a
    const { compound } = lap.row
    return { key: codes[k], driver: lap.code, label: codes[k], color: colors[k], tyre: compound && tyreInfo(compound, season).color, lane: k ? LANE_M : -LANE_M }
  }
  return {
    cars: [car(0), car(1)],
    timeOf: (key, t) => twin.raceTime(key === codes[1] ? 1 : 0, t),
    gapAt: twin.gapAt,
    paint(s, out) {
      const g = gain(s)
      const hex = color(s)
      ;[out.r, out.g, out.b] = hexToRgb(hex)
      // Too close to call is a pale wash that lets the asphalt through; a gain covers it.
      out.a = hex === PALE ? 0.3 : g == null ? 0.6 : 0.8
      out.rival = g != null && g < 0
    },
    bands: brakeBands(c),
    clear,
    levelM: twin.levelM,
  }
}
