// Umbrella pines, evergreens, cypresses and palms. Where each stands is numbers; they are drawn as one set of cards that
// turn to the camera, lit as the day lights them.
import * as THREE from 'three'
import { mod } from '../../replay/onboard/math'
import { newPathPoint, sampleArray, samplePath, type TrackModel } from '../../replay/onboard/track'
import type { DuskUniforms } from './dusk'
import type { Identity } from './identity'
import { Clearance, randomFrom } from './plan'
import { hides, isInland, nearest, sightLines, type Block } from './town'
import type { LineModel } from './line'
import type { Shore } from './water'

export const KINDS = { pine: 0, broad: 1, cypress: 2, palm: 3 } as const
/** Width against height, how far up the lowest leaf is, and the colour in shadow and in light. */
export const SPECIES = [
  { wide: 0.95, low: 0.62, dark: '#3a422e', light: '#8ca076' },
  { wide: 0.9, low: 0.3, dark: '#34442a', light: '#83995c' },
  { wide: 0.22, low: 0.04, dark: '#26331f', light: '#5d7243' },
  { wide: 0.75, low: 0.64, dark: '#40522c', light: '#9aad62' },
]

export interface Plant { x: number; y: number; z: number; h: number; kind: number; tint: number; s: number; near: boolean }

/** The crown as a block, so that it can be asked whether it hides a board. */
export function crown(t: Plant): Block {
  const sp = SPECIES[t.kind]
  const wide = sp.wide * t.h
  return { x: t.x, z: t.z - wide / 2, yaw: 0, wide, deep: wide, bottom: t.y + sp.low * t.h, high: (1 - sp.low) * t.h, base: t.y, tone: 0, kind: 0, awning: 0, seed: 0, where: 'front', s: t.s }
}

export function planTrees(m: TrackModel, line: LineModel, id: Identity, clear: Clearance, heightAt: (x: number, z: number) => number, shore: Shore | null, blocks: Block[], seed: number): Plant[] {
  const rnd = randomFrom(seed + 301)
  const out: Plant[] = []
  const sights = sightLines(m, line, id.boards)
  const p = newPathPoint()
  const L = m.length

  /** Metres outside this block's footprint; 0 inside. */
  const off = (b: Block, x: number, z: number) => {
    const cs = Math.cos(b.yaw)
    const sn = Math.sin(b.yaw)
    const lx = (x - b.x) * cs - (z - b.z) * sn
    const lz = (x - b.x) * sn + (z - b.z) * cs
    return Math.hypot(Math.max(0, Math.abs(lx) - b.wide / 2), Math.max(0, -lz, lz - b.deep))
  }
  const standing = blocks.filter((b) => b.where !== 'roof')
  const fits = (t: Plant, inside: number) => {
    const sp = SPECIES[t.kind]
    const r = (sp.wide * t.h) / 2
    // A crown may lean over the wall a little if it is high; it never reaches the road.
    const need = sp.low * t.h >= 5 ? Math.max(0.5, r - 1.5) : r * 0.8 + 0.2
    if (clear.room(t.x, t.z) < need) return false
    if (standing.some((b) => Math.abs(b.x - t.x) < 45 && Math.abs(b.z - t.z) < 45 && off(b, t.x, t.z) < r * 0.45)) return false
    if (out.some((o) => Math.hypot(o.x - t.x, o.z - t.z) < inside)) return false
    if (shore && shore.near(t.x, t.z, r)) return false
    const c = crown(t)
    return sights.every((v) => !hides(c, v.eye, v.board))
  }

  for (const row of id.trees ?? []) {
    const side = row.span.side === 'L' ? -1 : 1
    const span = mod(row.span.to - row.span.from, L)
    for (let d = 0; d <= span; d += row.every) {
      const s = mod(row.span.from + d + (rnd() - 0.5) * row.every * 0.3, L)
      const kind = KINDS[row.kind]
      const h = row.high * (0.9 + 0.2 * rnd())
      const tint = rnd()
      samplePath(m, s, p)
      const r = (SPECIES[kind].wide * h) / 2
      for (const extra of [0, 2, 4, 7, 12, 18, 26]) {
        const lat = side * (sampleArray(m, side < 0 ? m.vergeL : m.vergeR, s) + Math.max(row.past, SPECIES[kind].low * h >= 5 ? r - 1.4 : r * 0.85 + 0.3) + extra)
        const x = p.x - Math.cos(p.yaw) * lat
        const z = p.z + Math.sin(p.yaw) * lat
        const t: Plant = { x, z, y: Math.min(p.y, heightAt(x, z) + 1) - 0.3, h, kind, tint, s, near: true }
        if (!fits(t, row.every * 0.5)) continue
        out.push(t)
        break
      }
    }
  }

  // Green among the houses on the hill and the flat, which is what hides the bare ground between them.
  const count = id.town?.hillside?.trees ?? 0
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity
  for (let i = 0; i < m.n; i++) {
    x0 = Math.min(x0, m.x[i]); x1 = Math.max(x1, m.x[i]); z0 = Math.min(z0, m.z[i]); z1 = Math.max(z1, m.z[i])
  }
  for (let tries = 0, made = 0; made < count && tries < count * 40; tries++) {
    const x = x0 - 260 + rnd() * (x1 - x0 + 520)
    const z = z0 - 260 + rnd() * (z1 - z0 + 520)
    const near = nearest(m, x, z)
    if (near.d > (isInland(m, id, x, z, near.i) ? 300 : 150) || near.d < 12 || rnd() < near.d / 500) continue
    const kind = rnd() < 0.6 ? 1 : rnd() < 0.6 ? 0 : 2
    const t: Plant = { x, z, y: heightAt(x, z) - 0.3, h: 6 + rnd() * 6, kind, tint: rnd(), s: near.i * m.step, near: false }
    if (!fits(t, 5)) continue
    out.push(t)
    made++
  }
  return out
}


const BARK = '#8a6a52'
const TW = 192
const TH = 256

/** The four shapes, as heaps of leaves. Red = how much light a leaf catches, green = is there anything, blue = is it bark. */
function atlas(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas')
  canvas.width = TW * 4
  canvas.height = TH
  const g = canvas.getContext('2d')
  const rnd = randomFrom(4117)
  if (g) {
    g.fillStyle = '#000'
    g.fillRect(0, 0, canvas.width, canvas.height)
    const ink = (light: number) => (g.fillStyle = `rgb(${Math.round(Math.max(0, Math.min(1, light)) * 255)},255,0)`)
    const line = (w: number, ...pts: number[]) => {
      g.strokeStyle = 'rgb(110,255,255)'
      g.lineWidth = w
      g.beginPath()
      g.moveTo(pts[0], pts[1])
      g.quadraticCurveTo(pts[2], pts[3], pts[4], pts[5])
      g.stroke()
    }
    /** Leaves in a clump, lit from above. */
    const clump = (cx: number, cy: number, rx: number, ry: number, n: number) => {
      for (let i = 0; i < n; i++) {
        const a = rnd() * Math.PI * 2
        const q = Math.sqrt(rnd())
        const y = Math.sin(a) * q
        ink(0.5 - 0.42 * y + (rnd() - 0.5) * 0.35)
        g.beginPath()
        g.ellipse(cx + Math.cos(a) * q * rx, cy + y * ry, 1.5 + rnd() * 3, 1 + rnd() * 2, rnd() * 3, 0, 7)
        g.fill()
      }
    }
    // Pine: a leaning bare trunk, limbs, and one wide flat crown.
    line(9, TW * 0.44, TH, TW * 0.46, TH * 0.65, TW * 0.53, TH * 0.3)
    line(4, TW * 0.5, TH * 0.45, TW * 0.34, TH * 0.34, TW * 0.22, TH * 0.24)
    line(4, TW * 0.52, TH * 0.4, TW * 0.68, TH * 0.32, TW * 0.78, TH * 0.22)
    clump(TW * 0.5, TH * 0.17, TW * 0.44, TH * 0.15, 1500)
    for (let i = 0; i < 9; i++) clump(TW * (0.14 + 0.09 * i), TH * (0.19 + 0.05 * rnd()), TW * 0.11, TH * 0.08, 130)
    // Broad evergreen: a round head of many clumps.
    line(10, TW * 1.5, TH, TW * 1.5, TH * 0.8, TW * 1.48, TH * 0.55)
    for (let i = 0; i < 26; i++) {
      const a = rnd() * Math.PI * 2
      const q = Math.sqrt(rnd())
      clump(TW * (1.5 + Math.cos(a) * q * 0.33), TH * (0.37 + Math.sin(a) * q * 0.26), TW * 0.16, TH * 0.1, 190)
    }
    // Cypress: a tall narrow flame, drawn wide because its card is narrow.
    for (let i = 0; i < 60; i++) {
      const t = i / 59
      clump(TW * 2.5, TH * (0.05 + 0.9 * t), TW * 0.46 * Math.sin(Math.PI * (0.12 + 0.8 * t)), TH * 0.05, 90)
    }
    // Palm: a slim trunk and arching fronds.
    line(8, TW * 3.52, TH, TW * 3.46, TH * 0.6, TW * 3.5, TH * 0.24)
    for (let i = 0; i < 11; i++) {
      const a = -Math.PI * 0.06 - (i / 10) * Math.PI * 0.88
      const ex = TW * (3.5 + Math.cos(a) * 0.47)
      const ey = TH * (0.24 + Math.sin(a) * 0.2 + 0.12 * Math.abs(Math.cos(a)))
      for (let k = 1; k <= 14; k++) {
        const t = k / 14
        const px = TW * 3.5 + (ex - TW * 3.5) * t
        const py = TH * 0.24 + (ey - TH * 0.24) * t - TH * 0.16 * Math.sin(Math.PI * t) * Math.abs(Math.sin(a))
        clump(px, py, 9 * (1 - t * 0.6), 7 * (1 - t * 0.5), 16)
      }
    }
  }
  const tex = new THREE.CanvasTexture(canvas)
  tex.colorSpace = THREE.NoColorSpace
  return tex
}

/** `light` = the block of GLSL with fogged and daylight in it. */
export function buildPlants(u: DuskUniforms, plants: Plant[], light: string): THREE.Mesh {
  const g = new THREE.InstancedBufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute([-0.5, 0, 0, 0.5, 0, 0, 0.5, 1, 0, -0.5, 1, 0], 3))
  g.setIndex([0, 1, 2, 0, 2, 3])
  const at = new Float32Array(plants.length * 4)
  const look = new Float32Array(plants.length * 3)
  plants.forEach((t, i) => {
    at.set([t.x, t.y, t.z, t.h], i * 4)
    look.set([t.kind, SPECIES[t.kind].wide * (t.tint > 0.5 ? 1 : -1), t.tint], i * 3)
  })
  g.setAttribute('aAt', new THREE.InstancedBufferAttribute(at, 4))
  g.setAttribute('aLook', new THREE.InstancedBufferAttribute(look, 3))
  g.instanceCount = plants.length
  const vec = (h: string) => `vec3(${new THREE.Color(h).toArray().map((v) => v.toFixed(4)).join(', ')})`
  const pick = (key: 'dark' | 'light') => SPECIES.slice(0, 3).reduceRight((rest, sp, i) => `k < ${i}.5 ? ${vec(sp[key])} : ${rest}`, vec(SPECIES[3][key]))
  const mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    alphaToCoverage: true,
    uniforms: { ...u, uLeaves: { value: atlas() } },
    vertexShader: /* glsl */ `
      attribute vec4 aAt; attribute vec3 aLook; varying vec2 vUv; varying vec3 vDark; varying vec3 vLight; varying float vDist;
      void main() {
        vec2 to = normalize(cameraPosition.xz - aAt.xz);
        vec3 p = aAt.xyz + vec3(to.y, 0.0, -to.x) * position.x * aLook.y * aAt.w + vec3(0.0, position.y * aAt.w, 0.0);
        float k = aLook.x;
        vUv = vec2((k + clamp(position.x + 0.5, 0.004, 0.996)) / 4.0, position.y);
        float t = 0.85 + 0.3 * aLook.z;
        vDark = (${pick('dark')}) * t;
        vLight = (${pick('light')}) * t;
        vec4 mv = viewMatrix * vec4(p, 1.0);
        vDist = length(mv.xyz);
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      varying vec2 vUv; varying vec3 vDark; varying vec3 vLight; varying float vDist; uniform sampler2D uLeaves;
      ${light}
      void main() {
        vec4 t = texture2D(uLeaves, vUv);
        float a = clamp((t.g - 0.45) / max(fwidth(t.g), 0.02) + 0.5, 0.0, 1.0);
        if (a < 0.02) discard;
        float l = t.r / max(t.g, 0.2);
        vec3 leaf = mix(vDark, vLight, l);
        vec3 c = mix(leaf, ${vec(BARK)}, clamp(t.b / max(t.g, 0.2), 0.0, 1.0)) * (daylight(vec3(0.0, 1.0, 0.0)) * (0.35 + 0.55 * l) + 0.12);
        gl_FragColor = vec4(fogged(c, vDist), a);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  }))
  mesh.frustumCulled = false
  mesh.matrixAutoUpdate = false
  return mesh
}
