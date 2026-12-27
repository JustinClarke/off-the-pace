// Boards for a driver: 150, 100 and 50 m before the turn-in of every heavy stop, and at each corner an arrow board on the
// outside wall, straight ahead of the approach, with more arrows for a slower corner.
import * as THREE from 'three'
import { mod, wrapAngle } from '../../replay/onboard/math'
import { newPathPoint, sampleArray, samplePath, type TrackModel } from '../../replay/onboard/track'
import { DUSK_GLSL, type DuskUniforms } from './dusk'
import { worldAt } from './ground'
import type { Identity } from './identity'
import type { LineModel } from './line'

const COLS = 4
const ROWS = 12
const CW = 256
const CH = 128
export const DISTANCES = [150, 100, 50] as const
/** Colour never stands alone: the number of arrows says the same. */
const TONE = { 1: '#e8edf1', 2: '#ffb627', 3: '#ff4a3d' } as const

/** Lose less than this, m/s, and it is a lift, not a stop: no boards. */
const HEAVY = 25

export interface BrakeBoard { s: number; metres: number; side: 1 | -1 }

export function planBrakeBoards(m: TrackModel, line: LineModel): BrakeBoard[] {
  const out: BrakeBoard[] = []
  const stops = line.zones.filter((z) => z.drop > HEAVY)
  for (const z of stops) {
    const side = z.k > 0 ? 1 : -1
    for (const metres of DISTANCES) {
      const s = mod(z.turnIn - metres, m.length)
      // Another heavy stop comes first: two sets of numbers at once would be read for the wrong corner.
      const between = stops.some((o) => o !== z && mod(o.turnIn - s, m.length) < metres)
      // Still in the corner before: a board there would be read for the wrong one.
      // Nor in the middle of driving another one.
      const busy = line.zones.some((o) => o !== z && o.busyTo !== undefined && mod(s - o.from, m.length) < mod(o.busyTo - o.from, m.length))
      if (between || busy || Math.abs(sampleArray(m, m.k, s)) > 1 / 180) continue
      out.push({ s, metres, side })
    }
  }
  return out
}

/** Where, on the outside wall, a driver arriving at this bend is looking. */
export function boardSpot(m: TrackModel, turnIn: number, side: 1 | -1): number {
  const a = samplePath(m, turnIn - 25, newPathPoint())
  const p = newPathPoint()
  for (let d = 0; d < 150; d += 3) {
    samplePath(m, turnIn + d, p)
    const lat = side * sampleArray(m, side < 0 ? m.vergeL : m.vergeR, turnIn + d)
    const x = p.x - Math.cos(p.yaw) * lat - a.x
    const z = p.z + Math.sin(p.yaw) * lat - a.z
    const right = -x * Math.cos(a.yaw) + z * Math.sin(a.yaw)
    if (right * side < 3) return turnIn + d
  }
  return turnIn + 30
}

/** One board for each bend, never one in front of another. */
export function planCornerBoards(m: TrackModel, line: LineModel): { s: number; side: 1 | -1 }[] {
  const out: { s: number; side: 1 | -1 }[] = []
  for (const b of line.bends) {
    const side = b.k > 0 ? 1 : -1
    let s = boardSpot(m, b.turnIn, side)
    for (let t = 0; t < 4 && out.some((o) => o.side === side && Math.abs(mod(o.s - s + m.length / 2, m.length) - m.length / 2) < 9); t++) s += 9
    out.push({ s, side })
  }
  return out
}

export class Signs {
  readonly mesh: THREE.Mesh
  private readonly canvas = document.createElement('canvas')
  private readonly tex: THREE.CanvasTexture

  constructor(private readonly m: TrackModel, private line: LineModel, u: DuskUniforms, private readonly look?: Identity['boards']) {
    this.canvas.width = CW * COLS
    this.canvas.height = CH * ROWS
    this.draw()
    this.tex = new THREE.CanvasTexture(this.canvas)
    this.tex.colorSpace = THREE.SRGBColorSpace
    this.tex.anisotropy = 8
    this.mesh = new THREE.Mesh(this.build(), new THREE.ShaderMaterial({
      side: THREE.DoubleSide,
      uniforms: { ...u, uMap: { value: this.tex } },
      vertexShader: /* glsl */ `
        varying vec2 vUv; varying float vDist;
        void main() { vUv = uv; vec4 mv = modelViewMatrix * vec4(position, 1.0); vDist = length(mv.xyz); gl_Position = projectionMatrix * mv; }`,
      fragmentShader: /* glsl */ `
        varying vec2 vUv; varying float vDist; uniform sampler2D uMap;
        ${DUSK_GLSL}
        void main() {
          gl_FragColor = vec4(fogged(texture2D(uMap, vUv).rgb * (gl_FrontFacing ? 1.12 : 0.03), vDist * 0.35), 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    }))
    this.mesh.matrixAutoUpdate = false
    if (look) {
      // Behind the wall, so behind the fence: drawn after it, or its mesh veils them.
      ;(this.mesh.material as THREE.ShaderMaterial).transparent = true
      this.mesh.renderOrder = 2
    }
  }

  private build() {
    const { m, line, look } = this
    const pos: number[] = []
    const uv: number[] = []
    const index: number[] = []
    const panel = (cell: number, x: number, y: number, z: number, yaw: number, w: number, h: number, foot: number, one = false) => {
      const rx = -Math.cos(yaw)
      const rz = Math.sin(yaw)
      const u0 = (cell % COLS) / COLS
      const v = 1 - Math.floor(cell / COLS) / ROWS
      const quad = (o: number, half: number, y0: number, y1: number, flat: boolean) => {
        const n = pos.length / 3
        for (const [a, b] of [[-1, 0], [1, 0], [1, 1], [-1, 1]]) {
          pos.push(x + rx * (o + a * half), b ? y1 : y0, z + rz * (o + a * half))
          // Posts take the dark frame of their own cell.
          if (flat) uv.push(u0 + 0.0015, v - 0.001)
          else uv.push(u0 + (a > 0 ? 1 / COLS : 0), v - (b ? 0 : 1 / ROWS))
        }
        index.push(n, n + 1, n + 2, n, n + 2, n + 3)
      }
      quad(0, w / 2, y, y + h, false)
      // A big board turned to face the driver reaches over the wall, well above any car. Its one post stands behind the wall.
      for (const o of one ? [0] : [-w * 0.36, w * 0.36]) quad(o, one ? 0.1 : 0.06, foot, y, true)
    }

    const p = newPathPoint()
    const q = newPathPoint()
    for (const b of planBrakeBoards(m, line)) {
      const half = sampleArray(m, b.side < 0 ? m.halfL : m.halfR, b.s)
      const verge = sampleArray(m, b.side < 0 ? m.vergeL : m.vergeR, b.s)
      const lat = look ? verge + look.brakePast : Math.max(half + 2.1, Math.min(half + 3.9, verge - 1.75))
      worldAt(m, b.s, b.side * lat, p)
      const yaw = p.yaw + b.side * 0.1
      const [w, h] = look?.brake ?? [3.2, 1.6]
      panel(DISTANCES.indexOf(b.metres as (typeof DISTANCES)[number]), p.x, p.y + (look?.brakeFoot ?? 0.8), p.z, yaw, w, h, p.y - 0.5)
    }
    const spots = planCornerBoards(m, line)
    line.bends.slice(0, COLS * (ROWS - 1)).forEach((b, i) => {
      const { s, side } = spots[i]
      const verge = sampleArray(m, side < 0 ? m.vergeL : m.vergeR, s)
      // Under a roof there is less room.
      const small = look?.small && s > look.small.from && s < look.small.to ? look.small : null
      worldAt(m, s, side * (verge + (small?.past ?? look?.cornerPast ?? 0.9)), p)
      samplePath(m, b.turnIn - 60, q)
      // Square to whoever is arriving.
      const yaw = Math.atan2(p.x - q.x, p.z - q.z)
      const face = q.yaw + wrapAngle(yaw - q.yaw)
      const [w, h] = small?.size ?? look?.corner ?? [6, 3]
      panel(COLS + i, p.x, look ? samplePath(m, s, q).y + look.cornerFoot : p.y + 1.85, p.z, face, w, h, p.y - 2, true)
    })
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
    g.setIndex(index)
    return g
  }

  /** Tell the same story as this line. */
  setLine(line: LineModel) {
    if (line === this.line) return
    this.line = line
    this.mesh.geometry.dispose()
    this.mesh.geometry = this.build()
    this.redraw()
  }

  private draw() {
    const g = this.canvas.getContext('2d')
    if (!g) return
    g.fillStyle = '#0a0e13'
    g.fillRect(0, 0, this.canvas.width, this.canvas.height)
    g.textBaseline = 'middle'
    const font = (px: number) => `800 ${px}px "Saira Condensed", "Arial Narrow", sans-serif`
    DISTANCES.forEach((d, i) => {
      const x = i * CW
      g.fillStyle = '#f2f5f7'
      g.fillRect(x + 5, 5, CW - 10, CH - 10)
      g.fillStyle = '#0a0e13'
      g.textAlign = 'center'
      g.font = font(116)
      g.fillText(String(d), x + 94, CH / 2 + 7, 160)
      // Three, two, one bars, as on a motorway exit.
      for (let b = 0; b < 3 - i; b++) {
        g.save()
        g.translate(x + 192 + b * 20 - (2 - i) * 10, CH / 2)
        g.transform(1, 0, -0.3, 1, 0, 0)
        g.fillRect(-5, -40, 11, 80)
        g.restore()
      }
    })
    this.line.bends.slice(0, COLS * (ROWS - 1)).forEach((b, i) => {
      const x = ((COLS + i) % COLS) * CW
      const y = Math.floor((COLS + i) / COLS) * CH
      const tone = TONE[b.grade]
      const left = b.k > 0
      g.fillStyle = tone
      g.fillRect(x + 4, y + 4, CW - 8, CH - 8)
      g.fillStyle = '#0a0e13'
      g.fillRect(x + 10, y + 10, CW - 20, CH - 20)
      g.fillStyle = '#ffffff'
      g.textAlign = 'center'
      g.font = font(b.text.length > 2 ? 72 : 88)
      g.fillText(b.text, left ? x + 206 : x + 50, y + CH / 2 + 5, 74)
      g.strokeStyle = tone
      g.lineWidth = 19
      g.lineJoin = 'miter'
      const mid = left ? x + 88 : x + 168
      const dir = left ? -1 : 1
      for (let c = 0; c < b.grade; c++) {
        const cx = mid + (c - (b.grade - 1) / 2) * 44
        g.beginPath()
        g.moveTo(cx - dir * 16, y + 28)
        g.lineTo(cx + dir * 16, y + CH / 2)
        g.lineTo(cx - dir * 16, y + CH - 28)
        g.stroke()
      }
    })
  }

  /** Call when the web font has arrived. */
  redraw() {
    this.draw()
    this.tex.needsUpdate = true
  }

  dispose() {
    this.tex.dispose()
  }
}
