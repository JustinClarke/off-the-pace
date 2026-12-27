// Everything that stands beside the road, drawn from plan.ts: floodlights, stands, marshal posts and trees, each kind one
// instanced draw, and the ground under them. All invented; none of it is a likeness of the real place.
import * as THREE from 'three'
import type { TrackModel } from '../../replay/onboard/track'
import { glslColour } from './day'
import { DUSK_GLSL, NOISE_GLSL, dusk, type DuskUniforms } from './dusk'
import type { Identity } from './identity'
import { MAST_H, STAND, TREE_KINDS, randomFrom, type Clearance, type Placed, type Tree } from './plan'

const OUT = /* glsl */ `
  #include <tonemapping_fragment>
  #include <colorspace_fragment>`

/** What a face is made of. The numbers are read by the shader below. */
const enum Mat { Steel, Crowd, Roof, Lamp, Orange, Led, Concrete, Window, White }

/** Flat faces with their size in metres, so the shader can paint seats and panels at a true scale. */
class Shape {
  private readonly pos: number[] = []
  private readonly nor: number[] = []
  private readonly uv: number[] = []
  private readonly mat: number[] = []
  private readonly index: number[] = []

  /** Corners in order round the face: along u, then up v. */
  face(a: number[], b: number[], c: number[], d: number[], mat: Mat) {
    const A = new THREE.Vector3(...a)
    const u = new THREE.Vector3(...b).sub(A)
    const v = new THREE.Vector3(...d).sub(A)
    const n = u.clone().cross(v).normalize()
    const k = this.pos.length / 3
    this.pos.push(...a, ...b, ...c, ...d)
    for (let i = 0; i < 4; i++) {
      this.nor.push(n.x, n.y, n.z)
      this.mat.push(mat)
    }
    this.uv.push(0, 0, u.length(), 0, u.length(), v.length(), 0, v.length())
    this.index.push(k, k + 1, k + 2, k, k + 2, k + 3)
    return this
  }

  box(x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, mat: Mat) {
    return this
      .face([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], mat)
      .face([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], mat)
      .face([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], mat)
      .face([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], mat)
      .face([x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], mat)
  }

  build() {
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3))
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3))
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2))
    g.setAttribute('aMat', new THREE.Float32BufferAttribute(this.mat, 1))
    g.setIndex(this.index)
    return g
  }
}

/** Local frame of every shape: +Z away from the road, X along it, Y up, foot at 0. */
export const SHAPES = {
  mast: () => {
    const s = new Shape()
    s.box(-0.16, 0.16, -4, MAST_H - 1, -0.16, 0.16, Mat.Steel)
    s.box(-2.1, 2.1, MAST_H - 1.9, MAST_H, -0.12, 0.12, Mat.Steel)
    for (const y of [MAST_H - 1.75, MAST_H - 0.9]) for (const x of [-1.5, -0.5, 0.5, 1.5]) {
      s.face([x + 0.38, y, -0.16], [x - 0.38, y, -0.16], [x - 0.38, y + 0.7, -0.24], [x + 0.38, y + 0.7, -0.24], Mat.Lamp)
    }
    return s.build()
  },
  stand: () => {
    const s = new Shape()
    const h = STAND.half
    const D = STAND.deep
    // Front wall, seats in two tiers with a walkway between, back wall, roof on posts, a line of light under it.
    s.face([h, -4, 0], [-h, -4, 0], [-h, 2, 0], [h, 2, 0], Mat.Concrete)
    s.face([h, 2, 0], [-h, 2, 0], [-h, 4.8, 5], [h, 4.8, 5], Mat.Crowd)
    s.face([h, 4.8, 5], [-h, 4.8, 5], [-h, 5.8, 5.2], [h, 5.8, 5.2], Mat.Concrete)
    s.face([h, 5.8, 5.2], [-h, 5.8, 5.2], [-h, 10.2, 11.6], [h, 10.2, 11.6], Mat.Crowd)
    s.face([-h, -4, D], [h, -4, D], [h, 13.6, D], [-h, 13.6, D], Mat.Steel)
    s.face([h, 10.2, 11.6], [-h, 10.2, 11.6], [-h, 13.4, 11.8], [h, 13.4, 11.8], Mat.Window)
    for (const x of [-h, h]) s.face([x, -4, 0], [x, -4, D], [x, 10.2, D], [x, 2, 0], Mat.Steel)
    s.face([h, 14.4, 2.2], [-h, 14.4, 2.2], [-h, 13.5, D], [h, 13.5, D], Mat.Roof)
    s.face([-h, 14.7, 2.0], [h, 14.7, 2.0], [h, 13.9, D], [-h, 13.9, D], Mat.Steel)
    s.face([h, 14.3, 2], [-h, 14.3, 2], [-h, 14.8, 2], [h, 14.8, 2], Mat.Led)
    for (const x of [-h + 0.4, 0, h - 0.4]) s.box(x - 0.12, x + 0.12, 5, 14, 5.3, 5.5, Mat.Steel)
    return s.build()
  },
  post: () => {
    const s = new Shape()
    for (const x of [-1, 1]) for (const z of [0.2, 1.8]) s.box(x - 0.06, x + 0.06, -4, 1.7, z - 0.06, z + 0.06, Mat.Steel)
    s.box(-1.2, 1.2, 1.7, 2.75, 0, 2, Mat.Orange)
    s.face([1.15, 2.75, 0.05], [-1.15, 2.75, 0.05], [-1.15, 3.75, 0.05], [1.15, 3.75, 0.05], Mat.Window)
    s.face([1.2, 2.75, 2], [1.2, 2.75, 0], [1.2, 3.75, 0], [1.2, 3.75, 2], Mat.Window)
    s.face([-1.2, 2.75, 0], [-1.2, 2.75, 2], [-1.2, 3.75, 2], [-1.2, 3.75, 0], Mat.Window)
    s.box(-1.45, 1.45, 3.75, 3.95, -0.35, 2.2, Mat.White)
    s.box(-0.55, 0.55, 4.15, 4.95, -0.1, 0.0, Mat.Steel)
    s.face([0.5, 4.2, -0.12], [-0.5, 4.2, -0.12], [-0.5, 4.9, -0.12], [0.5, 4.9, -0.12], Mat.Led)
    return s.build()
  },
}

function kitMaterial(u: DuskUniforms) {
  return new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    uniforms: { ...u },
    vertexShader: /* glsl */ `
      attribute float aMat; varying float vM; varying vec2 vU; varying vec3 vN; varying float vDist; varying float vId;
      void main() {
        vM = aMat; vU = uv; vId = float(gl_InstanceID);
        vN = mat3(instanceMatrix) * normal;
        vec4 mv = modelViewMatrix * instanceMatrix * vec4(position, 1.0);
        vDist = length(mv.xyz);
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      varying float vM; varying vec2 vU; varying vec3 vN; varying float vDist; varying float vId;
      uniform vec4 uFlash; uniform float uTime;
      ${DUSK_GLSL}
      ${NOISE_GLSL}
      void main() {
        vec3 n = normalize(vN) * (gl_FrontFacing ? 1.0 : -1.0);
        vec3 day = daylight(n);
        int m = int(vM + 0.5);
        float haze = 1.0;
        vec3 c;
        if (m == ${Mat.Steel}) c = vec3(0.055, 0.060, 0.068) * day;
        else if (m == ${Mat.Crowd}) {
          // Rows of people: heads and shoulders close to, a grain of colour from far off.
          vec2 q = vec2(vU.x / 0.52, vU.y / 0.62);
          float fw = max(fwidth(q.x), fwidth(q.y));
          vec2 id = floor(q) + vId * 31.0;
          float r = hash(id), r2 = hash(id + 71.7);
          vec2 o = fract(q) - vec2(0.5 + (r2 - 0.5) * 0.25, 0.42);
          float body = smoothstep(0.46, 0.34, length(o * vec2(1.0, 0.85)));
          vec3 shirt = mix(vec3(0.20, 0.23, 0.30), r2 < 0.34 ? vec3(0.42, 0.13, 0.09) : r2 < 0.6 ? vec3(0.44, 0.40, 0.34) : vec3(0.10, 0.19, 0.30), 0.75);
          shirt = mix(shirt, vec3(0.40, 0.27, 0.19), smoothstep(0.06, 0.20, o.y));
          float here = step(0.13, r) * body;
          vec3 near = mix(vec3(0.030, 0.034, 0.042), shirt * (0.55 + 0.6 * r), here);
          // Too far to see anyone: patches of people instead, so it still reads as a crowd.
          vec2 far = vec2(vU.x / 1.7, vU.y / 0.95) + vId * 13.0;
          float fr = hash(floor(far)), fw2 = max(fwidth(far.x), fwidth(far.y));
          vec3 mass = vec3(0.135, 0.125, 0.125) * mix(0.45 + 1.1 * fr, 1.0, smoothstep(0.5, 1.6, fw2)) * mix(vec3(1.0), vec3(1.25, 0.9, 0.8), fract(fr * 7.0));
          c = mix(near, mass, smoothstep(0.30, 0.9, fw));
          c *= 0.72 + 0.28 * smoothstep(0.0, 0.15, abs(fract(vU.x / 6.7) - 0.5) - 0.06);
          c *= day * 0.65 + vec3(0.42, 0.42, 0.40);
          // Cameras going off: a few always, many when somebody has just done something.
          float beat = floor(uTime * 9.0 + r2 * 40.0);
          float pop = step(0.9992 - 0.035 * uFlash.a, hash(id * 0.13 + beat));
          c += vec3(2.2, 2.3, 2.6) * pop * step(0.001, uTime) * mix(smoothstep(0.4, 0.0, length(o)), 0.25, smoothstep(0.4, 1.4, fw));
        }
        else if (m == ${Mat.Roof}) {
          float tube = smoothstep(0.35, 0.05, abs(fract(vU.x / 5.0) - 0.5) * 5.0) * step(0.5, vU.y) * step(vU.y, 9.0);
          c = vec3(0.055, 0.058, 0.062) + vec3(1.3, 1.22, 1.05) * tube;
        }
        else if (m == ${Mat.Lamp}) { c = mix(vec3(3.2, 3.1, 2.8), uFlash.rgb * 3.0, 0.6 * uFlash.a); haze = 0.4; }
        else if (m == ${Mat.Orange}) c = mix(vec3(0.62, 0.20, 0.04), vec3(0.62), step(0.5, fract((vU.x + vU.y) / 0.9))) * (day * 0.6 + 0.18);
        else if (m == ${Mat.Led}) { c = mix(vec3(0.30, 0.31, 0.33), uFlash.rgb * 2.2, uFlash.a); haze = 0.6; }
        else if (m == ${Mat.Concrete}) c = vec3(0.16, 0.165, 0.175) * day * (0.85 + 0.15 * step(0.05, fract(vU.x / 2.5)));
        else if (m == ${Mat.Window}) {
          // Glass: some rooms lit, some not, and darker towards the floor.
          float pane = hash(vec2(floor(vU.x / 3.33), vId));
          c = mix(vec3(0.030, 0.038, 0.055), vec3(0.50, 0.33, 0.16), step(0.45, pane) * (0.55 + 0.45 * pane)) * (0.45 + 0.35 * vU.y);
          c = mix(c, vec3(0.05), (1.0 - smoothstep(0.04, 0.04 + fwidth(vU.x), abs(fract(vU.x / 1.11) - 0.5) * 1.11)) * 0.9);
        }
        else c = vec3(0.40, 0.42, 0.44) * day;
        gl_FragColor = vec4(fogged(c, vDist * haze), 1.0);
        ${OUT}
      }`,
  })
}

const UP = new THREE.Vector3(0, 1, 0)

/** Instances of one shape, each turned so its front looks at the road. */
function row(shape: THREE.BufferGeometry, mat: THREE.Material, spots: Placed[], down: number): THREE.InstancedMesh {
  const mesh = new THREE.InstancedMesh(shape, mat, Math.max(1, spots.length))
  const q = new THREE.Quaternion()
  const at = new THREE.Vector3()
  const one = new THREE.Vector3(1, 1, 1)
  const m = new THREE.Matrix4()
  spots.forEach((p, i) => {
    // Right of the road is heading minus a quarter turn; local +Z has to point away from the road.
    q.setFromAxisAngle(UP, p.yaw - (Math.sign(p.lat) * Math.PI) / 2)
    mesh.setMatrixAt(i, m.compose(at.set(p.x, p.y - down, p.z), q, one))
  })
  mesh.count = spots.length
  mesh.computeBoundingSphere()
  mesh.matrixAutoUpdate = false
  return mesh
}

export function buildKit(u: DuskUniforms, masts: Placed[], stands: Placed[], posts: Placed[]) {
  const mat = kitMaterial(u)
  return {
    masts: row(SHAPES.mast(), mat, masts, 0),
    stands: row(SHAPES.stand(), mat, stands, 0),
    posts: row(SHAPES.post(), mat, posts, 0),
  }
}

// --- Trees --------------------------------------------------------------------------------------------------------

const TW = 256
const TH = 384
/** Width of each kind against its height. */
export const TREE_WIDE = [0.80, 0.66, 0.42, 0.84]

/** Four trees drawn as heaps of leaves. Red = how much light a leaf catches, green = is there a leaf. */
function treeAtlas(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas')
  canvas.width = TW * TREE_KINDS
  canvas.height = TH
  const g = canvas.getContext('2d')
  const rnd = randomFrom(20260)
  if (g) {
    g.fillStyle = '#000'
    g.fillRect(0, 0, canvas.width, canvas.height)
    const ink = (light: number) => (g.fillStyle = `rgb(${Math.round(Math.max(0, Math.min(1, light)) * 255)},255,0)`)
    for (let k = 0; k < TREE_KINDS; k++) {
      g.save()
      g.beginPath()
      g.rect(k * TW, 0, TW, TH)
      g.clip()
      const cx = (k + 0.5) * TW
      ink(0.06)
      g.fillRect(cx - (k === 2 ? 4 : 7), TH * 0.6, k === 2 ? 8 : 14, TH * 0.4)
      if (k === 2) {
        // A conifer: tiers of drooping needles, widest at the foot.
        for (let i = 0; i < 3600; i++) {
          const t = rnd()
          const tier = (t * 11) % 1
          const wide = (0.05 + 0.40 * t) * TW * (0.55 + 0.45 * tier)
          const o = (rnd() * 2 - 1) * wide
          const y = TH * (0.03 + 0.90 * t)
          ink(0.16 + 0.55 * (1 - tier) * (0.5 + 0.5 * rnd()) - 0.12 * (Math.abs(o) / wide))
          g.beginPath()
          g.ellipse(cx + o, y + Math.abs(o) * 0.22, 2 + rnd() * 3.5, 1 + rnd() * 1.6, o > 0 ? 0.5 : -0.5, 0, 7)
          g.fill()
        }
      } else {
        // Crowns: a few big heaps, each a cloud of leaves, dark underneath and pale on top.
        const heaps: number[][] = []
        const n = k === 3 ? 9 : 12
        for (let i = 0; i < n; i++) {
          const a = rnd() * 6.283
          const q = Math.sqrt(rnd())
          const top = k === 3 ? 0.60 : k === 0 ? 0.36 : 0.40
          const rx = k === 1 ? 0.24 : 0.30
          const ry = k === 3 ? 0.20 : 0.25
          heaps.push([cx + Math.cos(a) * q * rx * TW, TH * (top + Math.sin(a) * q * ry), TW * (0.13 + 0.08 * rnd())])
        }
        if (k === 3) for (let i = 0; i < 6; i++) heaps.push([cx + (i - 2.5) * TW * 0.13, TH * 0.86, TW * 0.13])
        heaps.sort((a, b) => a[1] - b[1])
        for (const [hx, hy, hr] of heaps)
          for (let i = 0; i < 620; i++) {
            const a = rnd() * 6.283
            const q = Math.pow(rnd(), 0.62) * hr * 1.22
            const x = hx + Math.cos(a) * q
            const y = hy + Math.sin(a) * q * 0.86
            ink(0.36 - (0.34 * (y - hy)) / hr + 0.42 * (rnd() - 0.45) - (0.4 * (y - TH * 0.3)) / TH)
            g.beginPath()
            g.ellipse(x, y, 1.4 + rnd() * 2.4, 1.1 + rnd() * 1.6, rnd() * 3, 0, 7)
            g.fill()
          }
      }
      g.restore()
    }
  }
  const t = new THREE.CanvasTexture(canvas)
  t.colorSpace = THREE.NoColorSpace
  t.anisotropy = 4
  return t
}

/** Flat cut-outs that turn to face the driver: far enough back that nobody sees them do it. */
export function buildTrees(u: DuskUniforms, trees: Tree[]): THREE.Mesh {
  const g = new THREE.InstancedBufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute([-0.5, 0, 0, 0.5, 0, 0, 0.5, 1, 0, -0.5, 1, 0], 3))
  g.setIndex([0, 1, 2, 0, 2, 3])
  const at = new Float32Array(trees.length * 4)
  const look = new Float32Array(trees.length * 3)
  trees.forEach((t, i) => {
    at.set([t.x, t.y, t.z, t.h], i * 4)
    look.set([t.kind, TREE_WIDE[t.kind] * (t.tint > 0.5 ? 1 : -1), t.tint], i * 3)
  })
  g.setAttribute('aAt', new THREE.InstancedBufferAttribute(at, 4))
  g.setAttribute('aLook', new THREE.InstancedBufferAttribute(look, 3))
  g.instanceCount = trees.length
  const mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    alphaToCoverage: true,
    uniforms: { ...u, uMap: { value: treeAtlas() } },
    vertexShader: /* glsl */ `
      attribute vec4 aAt; attribute vec3 aLook; varying vec2 vUv; varying vec3 vTone; varying float vDist;
      void main() {
        vec2 to = normalize(cameraPosition.xz - aAt.xz);
        vec3 p = aAt.xyz + vec3(to.y, 0.0, -to.x) * position.x * aLook.y * aAt.w + vec3(0.0, position.y * aAt.w, 0.0);
        vUv = vec2((aLook.x + clamp(position.x + 0.5, 0.004, 0.996)) / ${TREE_KINDS}.0, position.y);
        vTone = mix(vec3(0.040, 0.066, 0.036), vec3(0.074, 0.078, 0.036), aLook.z * aLook.z) * (0.8 + 0.4 * fract(aLook.z * 7.0));
        vec4 mv = viewMatrix * vec4(p, 1.0);
        vDist = length(mv.xyz);
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      varying vec2 vUv; varying vec3 vTone; varying float vDist; uniform sampler2D uMap;
      ${DUSK_GLSL}
      void main() {
        vec4 t = texture2D(uMap, vUv);
        float a = clamp((t.g - 0.45) / max(fwidth(t.g), 0.02) + 0.5, 0.0, 1.0);
        if (a < 0.02) discard;
        float l = t.r / max(t.g, 0.2);
        vec2 look = normalize((uEye * vec3(gl_FragCoord.xy, 1.0)).xz);
        // With the glow behind you the leaves catch it; looking into it they are dark, with a thin bright edge.
        float into = 0.5 + 0.5 * dot(look, uSun.xz);
        vec3 c = vTone * (vec3(0.42, 0.52, 0.74) * (0.35 + 1.1 * l) + vec3(1.25, 0.72, 0.40) * l * (1.0 - into));
        c += vec3(0.16, 0.062, 0.016) * into * into * into * l * l * 2.2;
        gl_FragColor = vec4(fogged(c, vDist), a);
        ${OUT}
      }`,
  }))
  mesh.frustumCulled = false
  mesh.matrixAutoUpdate = false
  return mesh
}

// --- Ground -------------------------------------------------------------------------------------------------------

/** The replay's ground is a plain grid of heights: read it back. */
export class Heights {
  private readonly p: ArrayLike<number>
  private readonly nx: number
  private readonly nz: number
  private readonly cell: number
  constructor(ground: THREE.Mesh) {
    this.p = ground.geometry.getAttribute('position').array
    let nx = 1
    while (this.p[nx * 3 + 2] === this.p[2]) nx++
    this.nx = nx
    this.nz = this.p.length / 3 / nx
    this.cell = this.p[3] - this.p[0]
  }

  at = (x: number, z: number): number => {
    const { p, nx, nz, cell } = this
    const u = Math.min(nx - 1.001, Math.max(0, (x - p[0]) / cell))
    const w = Math.min(nz - 1.001, Math.max(0, (z - p[2]) / cell))
    const a = Math.floor(w) * nx + Math.floor(u)
    const fu = u % 1
    const fw = w % 1
    const y = (i: number) => p[i * 3 + 1]
    return fu + fw <= 1
      ? y(a) + (y(a + 1) - y(a)) * fu + (y(a + nx) - y(a)) * fw
      : y(a + nx + 1) + (y(a + nx) - y(a + nx + 1)) * (1 - fu) + (y(a + 1) - y(a + nx + 1)) * (1 - fw)
  }

  /** Darkness under the trees, per corner of the grid. */
  shade(trees: Tree[]): Float32Array {
    const { p, nx, nz, cell } = this
    const out = new Float32Array(nx * nz)
    for (const t of trees) {
      const u = (t.x - p[0]) / cell
      const w = (t.z - p[2]) / cell
      const i = Math.floor(u)
      const j = Math.floor(w)
      if (i < 0 || j < 0 || i >= nx - 1 || j >= nz - 1) continue
      const k = t.h / 11
      out[j * nx + i] += k * (1 - u + i) * (1 - w + j)
      out[j * nx + i + 1] += k * (u - i) * (1 - w + j)
      out[(j + 1) * nx + i] += k * (1 - u + i) * (w - j)
      out[(j + 1) * nx + i + 1] += k * (u - i) * (w - j)
    }
    return out.map((v) => 1 - Math.exp(-v * 1.2))
  }
}

/** Fields: tufted and patched close by, broad strokes further off, dark where the woods stand. */
export function paintGround(ground: THREE.Mesh, u: DuskUniforms, shade: Float32Array) {
  ground.geometry.setAttribute('aShade', new THREE.BufferAttribute(shade, 1))
  ;(ground.material as THREE.Material).dispose()
  ground.material = new THREE.ShaderMaterial({
    uniforms: { ...u },
    vertexShader: /* glsl */ `
      attribute float aShade; varying vec3 vP; varying vec3 vN; varying float vDist; varying float vShade;
      void main() { vP = position; vN = normal; vShade = aShade; vec4 mv = modelViewMatrix * vec4(position, 1.0); vDist = length(mv.xyz); gl_Position = projectionMatrix * mv; }`,
    fragmentShader: /* glsl */ `
      varying vec3 vP; varying vec3 vN; varying float vDist; varying float vShade;
      ${DUSK_GLSL}
      ${NOISE_GLSL}
      void main() {
        float field = noise(vP.xz / 64.0), patch1 = noise(vP.xz / 17.0 + 9.0);
        vec3 c = mix(vec3(0.036, 0.058, 0.026), vec3(0.078, 0.078, 0.034), smoothstep(0.30, 0.78, field * 0.65 + patch1 * 0.35));
        c *= 1.0 + (noise(vP.xz * 1.3) - 0.5) * 0.7 * exp(-vDist / 70.0) + (noise(vP.xz / 5.0) - 0.5) * 0.35 * exp(-vDist / 300.0);
        c *= 1.0 - 0.62 * vShade;
        vec3 n = normalize(vN * vec3(2.2, 1.0, 2.2));
        gl_FragColor = vec4(fogged(c * daylight(n) * 1.15, vDist), 1.0);
        ${OUT}
      }`,
  })
  return ground
}

/** Where the road stands high above the ground (Monaco, Spa) the replay's bank ends in the air. Carry it down as a stone wall. */
export function buildBanks(m: TrackModel, u: DuskUniforms, heightAt: (x: number, z: number) => number, clear: Clearance, look?: Identity['bank']): THREE.Mesh | null {
  const pos: number[] = []
  const at: number[] = []
  const index: number[] = []
  for (const side of [-1, 1]) {
    const verge = side < 0 ? m.vergeL : m.vergeR
    let prev = -1
    for (let q = 0; q <= m.n; q++) {
      const i = q % m.n
      // road.ts: the bank runs out 2.5 m and drops 6.
      const lat = side * (verge[i] + 2.42)
      const x = m.x[i] - Math.cos(m.yaw[i]) * lat
      const z = m.z[i] + Math.sin(m.yaw[i]) * lat
      const foot = heightAt(x, z)
      if (m.bridge[i] > 0 || foot > m.y[i] - 5.4 || clear.room(x, z, i * m.step) < 0.3) {
        prev = -1
        continue
      }
      const v = pos.length / 3
      pos.push(x, m.y[i] - 5.6, z, x, foot - 2, z)
      // With arches, the height is told as metres below the top of the wall.
      const top = look?.arches ? m.y[i] - 5.6 : 0
      at.push(q * m.step, m.y[i] - 5.6 - top, q * m.step, foot - 2 - top)
      if (prev >= 0) index.push(prev, prev + 1, v, prev + 1, v + 1, v)
      prev = v
    }
  }
  if (!index.length) return null
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.setAttribute('uv', new THREE.Float32BufferAttribute(at, 2))
  g.setIndex(index)
  g.computeVertexNormals()
  const material = new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    uniforms: { ...u },
    vertexShader: /* glsl */ `
      varying vec2 vU; varying vec3 vN; varying float vDist;
      void main() { vU = uv; vN = normal; vec4 mv = modelViewMatrix * vec4(position, 1.0); vDist = length(mv.xyz); gl_Position = projectionMatrix * mv; }`,
    fragmentShader: /* glsl */ `
      varying vec2 vU; varying vec3 vN; varying float vDist;
      ${DUSK_GLSL}
      ${NOISE_GLSL}
      void main() {
        // Courses of stone, each shifted against the last.
        float row = floor(vU.y / 0.7);
        vec2 q = vec2(vU.x / 1.5 + 0.5 * mod(row, 2.0), vU.y / 0.7);
        vec2 e = abs(fract(q) - 0.5), w = max(fwidth(q), 1e-4);
        float gap = max(smoothstep(0.47 - w.x, 0.47, e.x), smoothstep(0.44 - w.y, 0.44, e.y)) * (1.0 - smoothstep(0.2, 0.7, max(w.x, w.y)));
        vec3 c = vec3(0.135, 0.125, 0.112) * (0.8 + 0.4 * hash(floor(q))) * (1.0 - 0.5 * gap);
        vec3 n = normalize(vN) * (gl_FrontFacing ? 1.0 : -1.0);
        gl_FragColor = vec4(fogged(c * daylight(n), vDist), 1.0);
        ${OUT}
      }`,
  })
  if (look) material.fragmentShader = bankShader(material.fragmentShader, look).text
  const mesh = new THREE.Mesh(g, material)
  mesh.matrixAutoUpdate = false
  return mesh
}

/** Another stone, other courses, and blind arches under the top three metres. */
export function bankShader(src: string, look: NonNullable<Identity['bank']>): { text: string; missing: string[] } {
  const missing: string[] = []
  let text = src
  const swap = (a: string, b: string) => {
    if (!text.includes(a)) missing.push(a)
    text = text.replace(a, () => b)
  }
  const h = look.course.toFixed(2)
  swap('float row = floor(vU.y / 0.7);', `float row = floor(vU.y / ${h});`)
  swap('mod(row, 2.0), vU.y / 0.7);', `mod(row, 2.0), vU.y / ${h});`)
  swap('vec3 c = vec3(0.135, 0.125, 0.112) * (0.8 + 0.4 * hash(floor(q))) * (1.0 - 0.5 * gap);', `vec3 c = ${glslColour(look.colour, 0.75)} * (0.93 + 0.14 * hash(floor(q))) * (1.0 - 0.15 * gap);${!look.arches ? '' : /* glsl */ `
        // Plain masonry, with a shallow blind arch now and then.
        float ax = (fract(vU.x / 24.0) - 0.5) * 24.0, deep = -vU.y - 3.0 - (2.5 - sqrt(max(6.25 - ax * ax, 0.0)));
        float aw = max(fwidth(ax), 1e-3), ah = max(fwidth(vU.y), 1e-3);
        float arch = (1.0 - smoothstep(2.5 - aw, 2.5 + aw, abs(ax))) * smoothstep(-ah, ah, deep) * (1.0 - smoothstep(9.0 - ah, 9.0 + ah, -vU.y));
        float rim = (1.0 - smoothstep(2.9 - aw, 2.9 + aw, abs(ax))) * smoothstep(-ah, ah, deep + 0.4) * (1.0 - smoothstep(9.0 - ah, 9.0 + ah, -vU.y)) * (1.0 - arch);
        c = mix(c * (1.0 + 0.14 * rim), c * 0.74, arch);`}`)
  return { text, missing }
}

// --- Start gantry ---------------------------------------------------------------------------------------------------

/** The replay's gantry, with a band of light across it that answers to the lap just driven. */
export function lightGantry(group: THREE.Group, u: DuskUniforms, m: TrackModel) {
  const beam = group.children.reduce((a, b) => {
    const w = (o: THREE.Object3D) => ((o as THREE.Mesh).geometry as THREE.BoxGeometry).parameters.width
    return w(b) > w(a) ? b : a
  })
  const wide = ((beam as THREE.Mesh).geometry as THREE.BoxGeometry).parameters.width
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(wide - 0.6, 0.72), new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    uniforms: { ...u },
    vertexShader: /* glsl */ `
      varying vec2 vU; varying float vDist;
      void main() { vU = position.xy; vec4 mv = modelViewMatrix * vec4(position, 1.0); vDist = length(mv.xyz); gl_Position = projectionMatrix * mv; }`,
    fragmentShader: /* glsl */ `
      varying vec2 vU; varying float vDist; uniform vec4 uFlash;
      ${DUSK_GLSL}
      void main() {
        float fw = max(fwidth(vU.x), 1e-4);
        // Leaning bars, so it is a pattern as well as a colour.
        float bar = smoothstep(0.0, 0.1 + fw, abs(fract((vU.x + vU.y * 0.7) / 1.6) - 0.5) - 0.18);
        vec3 c = mix(vec3(0.06, 0.075, 0.09) + 0.10 * bar, uFlash.rgb * (0.5 + 1.7 * bar), uFlash.a);
        gl_FragColor = vec4(fogged(c, vDist * 0.5), 1.0);
        ${OUT}
      }`,
  }))
  mesh.position.set(beam.position.x, beam.position.y, beam.position.z - 0.43)
  mesh.rotation.y = Math.PI
  mesh.name = `gantry-light-${m.n}`
  group.add(mesh)
}

/** Lit garages: a little brighter than the replay's, which are seen from the air. */
export const lightGarages = (o: THREE.Mesh, u: DuskUniforms) =>
  dusk(o, u, (s) => s.replace('gl_FragColor = vec4(fogged(c, vDist), 1.0);', () => 'gl_FragColor = vec4(fogged(c * vec3(3.2, 2.9, 2.5), vDist), 1.0);'))

/** How far outside every wall of the circuit this spot is, metres; negative = inside one. Looks no further than 30 m. */
function outsideWalls(m: TrackModel, x: number, z: number): number {
  let best = 30
  for (let i = 0; i < m.n; i++) {
    const dx = x - m.x[i]
    const dz = z - m.z[i]
    if (Math.abs(dx) > 32 || Math.abs(dz) > 32 || Math.abs(dx * Math.sin(m.yaw[i]) + dz * Math.cos(m.yaw[i])) > m.step * 1.5) continue
    const lat = -dx * Math.cos(m.yaw[i]) + dz * Math.sin(m.yaw[i])
    best = Math.min(best, lat > 0 ? lat - m.vergeR[i] : -lat - m.vergeL[i])
  }
  return best
}

/**
 * The replay's garages follow the pit lane, and where the circuit turns back on itself (Monaco) they stand on the road. Take
 * those bays away and close the ends. False = nothing worth keeping is left.
 */
export function trimGarages(o: THREE.Mesh, m: TrackModel): boolean {
  const g = o.geometry
  const P = g.getAttribute('position')
  const rows = P.count / 4
  const good = Array.from({ length: rows }, (_, r) => {
    const a = r * 4 + 1
    const b = r * 4 + 2
    for (let q = 0; q <= 4; q++) {
      const f = q / 4
      if (outsideWalls(m, P.getX(a) + (P.getX(b) - P.getX(a)) * f, P.getZ(a) + (P.getZ(b) - P.getZ(a)) * f) < 0.2) return false
    }
    return true
  })
  if (good.every(Boolean)) return true
  const index: number[] = []
  for (let a = 0; a < rows; a++) {
    let b = a
    while (b < rows && good[b]) b++
    // Two bays or more: less is a hut.
    if ((b - a) * 2 >= 14) {
      for (let r = a + 1; r < b; r++) for (const c of [0, 1, 2]) index.push(r * 4 - 4 + c, r * 4 - 3 + c, r * 4 + c, r * 4 - 3 + c, r * 4 + 1 + c, r * 4 + c)
      for (const v of [a * 4, b * 4 - 4]) index.push(v, v + 1, v + 2, v, v + 2, v + 3)
    }
    a = b
  }
  g.setIndex(index)
  return index.length > 0
}
