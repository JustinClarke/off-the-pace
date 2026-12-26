// A second colour for the rival that no viewer can mistake for the first.
import { accent, hexToRgb } from '../core/format'

type V3 = [number, number, number]
const linear = (hex: string): V3 => hexToRgb(hex).map((v) => { const c = v / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4 }) as V3
const mul = (m: number[], v: V3): V3 => [0, 3, 6].map((r) => m[r] * v[0] + m[r + 1] * v[1] + m[r + 2] * v[2]) as V3
/** Full red-, green- and blue-blindness on linear RGB (Machado, Oliveira and Fernandes, 2009). */
const SIGHT = [
  [1, 0, 0, 0, 1, 0, 0, 0, 1],
  [0.152286, 1.052583, -0.204868, 0.114503, 0.786281, 0.099216, -0.003882, -0.048116, 1.051998],
  [0.367322, 0.860646, -0.227968, 0.280085, 0.672501, 0.047413, -0.01182, 0.04294, 0.968881],
  [1.255528, -0.076749, -0.178779, -0.078411, 0.930809, 0.147602, 0.004733, 0.691367, 0.3039],
]
function oklab(v: V3): V3 {
  const [r, g, b] = v.map((x) => Math.max(0, x))
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b)
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b)
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b)
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s]
}
/** Distance between two colours for whoever finds them hardest to tell apart. 0 = the same. */
export function apart(a: string, b: string): number {
  return Math.min(...SIGHT.map((m) => {
    const p = oklab(mul(m, linear(a)))
    const q = oklab(mul(m, linear(b)))
    return Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2])
  }))
}

const CLEAR = 0.16
/** None is a fixed meaning elsewhere in the replay (green gain, red loss, amber caution, purple fastest). */
const SPARES = ['#ff9b52', '#6cb2ff', '#ff86c8', '#f2f5f7']
/** Greys disappear into the road. */
const vivid = (hex: string) => { const c = hexToRgb(hex); return Math.max(...c) - Math.min(...c) > 60 }

/** The rival's team colour when it is clearly different, otherwise the first spare that is. */
export function rivalColor(mine: string, team: string): string {
  const own = accent(team)
  if (vivid(own) && apart(mine, own) >= CLEAR) return own
  return SPARES.find((c) => apart(mine, c) >= CLEAR) ?? [...SPARES].sort((p, q) => apart(mine, q) - apart(mine, p))[0]
}
