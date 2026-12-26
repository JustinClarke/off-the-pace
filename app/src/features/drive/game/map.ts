// The small map: the road as one SVG path, turned the way the circuit is usually shown.
import type { TrackModel } from '../../replay/onboard/track'

export interface MiniMap {
  w: number
  h: number
  path: string
  /** Mark across the road where the lap starts. */
  line: string
  /** World X and Z to map units. */
  px(x: number, z: number): number
  py(x: number, z: number): number
}

export function miniMap(m: TrackModel, rotationDeg: number, w: number, h: number, pad = 10): MiniMap {
  const a = (rotationDeg * Math.PI) / 180
  const cos = Math.cos(a)
  const sin = Math.sin(a)
  // World Z points south, the race's y points north.
  const u = (x: number, z: number) => x * cos - z * sin
  const v = (x: number, z: number) => x * sin + z * cos
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity
  for (let i = 0; i < m.n; i++) {
    const p = u(m.x[i], m.z[i])
    const q = v(m.x[i], m.z[i])
    x0 = Math.min(x0, p); x1 = Math.max(x1, p); y0 = Math.min(y0, q); y1 = Math.max(y1, q)
  }
  const k = Math.min((w - pad * 2) / (x1 - x0), (h - pad * 2) / (y1 - y0))
  const px = (x: number, z: number) => w / 2 + (u(x, z) - (x0 + x1) / 2) * k
  const py = (x: number, z: number) => h / 2 + (v(x, z) - (y0 + y1) / 2) * k
  const pts: string[] = []
  const every = Math.max(1, Math.round(12 / m.step))
  for (let i = 0; i < m.n; i += every) pts.push(`${px(m.x[i], m.z[i]).toFixed(1)} ${py(m.x[i], m.z[i]).toFixed(1)}`)
  const rx = -Math.cos(m.yaw[0]) * (7 / k)
  const rz = Math.sin(m.yaw[0]) * (7 / k)
  const f = (n: number) => n.toFixed(1)
  const line = `M${f(px(m.x[0] - rx, m.z[0] - rz))} ${f(py(m.x[0] - rx, m.z[0] - rz))}L${f(px(m.x[0] + rx, m.z[0] + rz))} ${f(py(m.x[0] + rx, m.z[0] + rz))}`
  return { w, h, path: `M${pts.join('L')}Z`, line, px, py }
}
