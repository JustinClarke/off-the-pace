// The light of the drive: a deep dusk with the sun just gone. One sky, and one haze that takes the colour of the sky behind
// it, so the far trees, the hills and the horizon all sit in the same air. Invented, and the same for every circuit.
import * as THREE from 'three'
import { FOG_GLSL, type SharedUniforms } from '../../replay/onboard/road'

const OUT = /* glsl */ `
  #include <tonemapping_fragment>
  #include <colorspace_fragment>`

export const NOISE_GLSL = /* glsl */ `
float hash(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}
`

/** Stands in for the replay's fog wherever its shaders are used, and is what this folder's own shaders use. */
export const DUSK_GLSL = /* glsl */ `
uniform vec3 uFog; uniform float uFogK; uniform vec3 uSun; uniform mat3 uEye;
// The sky just above the horizon, for a level direction of length one.
vec3 horizonAt(vec2 h) {
  float a = 0.5 + 0.5 * dot(h, uSun.xz);
  float w = a * a * a;
  return vec3(0.070, 0.082, 0.128) + vec3(0.110, 0.050, 0.030) * w + vec3(0.62, 0.225, 0.030) * w * w * w;
}
vec3 fogged(vec3 c, float d) {
  vec3 e = uEye * vec3(gl_FragCoord.xy, 1.0);
  float f = d * uFogK;
  return mix(horizonAt(normalize(e.xz)) * 0.66, c, exp(-f * (0.62 + f)));
}
// What falls on a surface: a cool sky from above, the last warm light from low on one side.
vec3 daylight(vec3 n) {
  float sun = max(dot(n, normalize(vec3(uSun.x, 0.30, uSun.z))), 0.0);
  return vec3(0.42, 0.52, 0.74) * (0.62 + 0.38 * n.y) + vec3(1.15, 0.56, 0.27) * sun;
}
`

export type DuskUniforms = SharedUniforms & {
  uSun: { value: THREE.Vector3 }
  uEye: { value: THREE.Matrix3 }
  /** Colour and strength of the flourish at the line. */
  uFlash: { value: THREE.Vector4 }
  /** How far down the road it has run, and how long its tail is, metres. */
  uWave: { value: THREE.Vector2 }
  /** Seconds, for the crowd's cameras. Stands still when calm. */
  uTime: { value: number }
}

/** `azimuth` = the yaw towards the glow. */
export function duskUniforms(azimuth: number, fogK: number): DuskUniforms {
  return {
    uAccent: { value: new THREE.Color('#8fa3b5') },
    uFog: { value: new THREE.Color(0x16222e) },
    uFogK: { value: fogK },
    // The strip of light on top of the walls draws the shape of the road from a long way off.
    uStatus: { value: new THREE.Color(0.40, 0.44, 0.48) },
    uSun: { value: new THREE.Vector3(Math.sin(azimuth), -0.035, Math.cos(azimuth)) },
    uEye: { value: new THREE.Matrix3() },
    uFlash: { value: new THREE.Vector4(0, 0, 0, 0) },
    uWave: { value: new THREE.Vector2(0, 1) },
    uTime: { value: 0 },
  }
}

const X = new THREE.Vector3()
const Y = new THREE.Vector3()
const Z = new THREE.Vector3()

/** Turns a pixel into the direction it looks in. w, h in real pixels. */
export function aimEye(eye: THREE.Matrix3, camera: THREE.PerspectiveCamera, w: number, h: number) {
  camera.matrixWorld.extractBasis(X, Y, Z)
  const ty = Math.tan((camera.fov * Math.PI) / 360)
  const tx = ty * camera.aspect
  const a = (2 * tx) / w
  const b = (2 * ty) / h
  eye.set(
    X.x * a, Y.x * b, -Z.x - X.x * tx - Y.x * ty,
    X.y * a, Y.y * b, -Z.y - X.y * tx - Y.y * ty,
    X.z * a, Y.z * b, -Z.z - X.z * tx - Y.z * ty,
  )
}

/** Put one of the replay's materials in this air. `edit` can change the rest of its text. */
export function dusk<T extends THREE.Object3D>(o: T, u: DuskUniforms, edit: (src: string) => string = (s) => s): T {
  const m = (o as unknown as THREE.Mesh).material as THREE.ShaderMaterial
  m.fragmentShader = edit(m.fragmentShader.replace(FOG_GLSL, () => DUSK_GLSL))
  Object.assign(m.uniforms, u)
  m.needsUpdate = true
  return o
}

/** Drawn after everything solid, so only the sky that shows is paid for. */
export function buildSky(u: DuskUniforms, seed: number): THREE.Mesh {
  const mesh = new THREE.Mesh(
    new THREE.SphereGeometry(1, 24, 16),
    new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: { ...u, uSeed: { value: seed % 97 } },
      vertexShader: /* glsl */ `
        varying vec3 vD;
        void main() { vD = position; vec4 p = projectionMatrix * vec4(mat3(modelViewMatrix) * position, 1.0); gl_Position = p.xyww; }`,
      fragmentShader: /* glsl */ `
        varying vec3 vD; uniform float uSeed;
        ${DUSK_GLSL}
        ${NOISE_GLSL}
        float fbm(vec2 p) { return noise(p) * 0.52 + noise(p * 2.1 + 7.3) * 0.27 + noise(p * 4.3 + 1.7) * 0.14 + noise(p * 9.1 + 3.1) * 0.07; }
        void main() {
          vec3 d = normalize(vD);
          vec2 hz = normalize(d.xz + 1e-5);
          float h = d.y, up = max(h, 0.0);
          float a = 0.5 + 0.5 * dot(hz, uSun.xz);
          float w = a * a * a;
          vec3 hor = horizonAt(hz);
          vec3 c = mix(vec3(0.0040, 0.0066, 0.0165), mix(vec3(0.020, 0.032, 0.066), vec3(0.062, 0.046, 0.082), w), exp(-up * 3.6));
          c = mix(c, hor, exp(-up * 10.0));
          // Opposite the glow, the pink band over the shadow of the ground.
          c += vec3(0.060, 0.030, 0.040) * (1.0 - a) * exp(-pow((up - 0.13) / 0.07, 2.0));
          c += vec3(0.95, 0.38, 0.06) * exp(-length(vec2(acos(clamp(dot(hz, uSun.xz), -1.0, 1.0)) * 0.42, h - uSun.y)) * 9.0);

          // Stars, where it is dark enough.
          vec3 cell = floor(d * 190.0), o = fract(d * 190.0) - 0.5;
          float r = hash(cell.xy + cell.z * 17.3);
          c += vec3(0.42, 0.46, 0.55) * step(0.9972, r) * smoothstep(0.34, 0.0, length(o)) * smoothstep(0.18, 0.55, h) * (1.0 - 0.8 * w);

          // Long thin cloud, lit from underneath on the side of the glow.
          if (h > 0.012) {
            vec2 p = d.xz / (h + 0.11);
            p = vec2(dot(p, uSun.xz), dot(p, vec2(uSun.z, -uSun.x))) * vec2(0.95, 0.36) + uSeed;
            float n = fbm(p);
            float cover = smoothstep(0.47, 0.72, n) * smoothstep(0.012, 0.06, h) * smoothstep(0.95, 0.25, h);
            float under = clamp((n - fbm(p + vec2(0.16, 0.05))) * 4.5 + 0.35, 0.0, 1.0);
            vec3 lit = mix(vec3(0.020, 0.027, 0.055), hor * 1.35 + vec3(0.12, 0.035, 0.03) * w, under * (0.25 + 0.75 * w));
            c = mix(c, lit, cover * 0.82);
          }

          // Two lines of hills, the nearer one wooded and with a few windows lit.
          float e = max(fwidth(h), 1e-4);
          float farHill = 0.018 + 0.040 * noise(hz * 3.1 + uSeed) + 0.012 * noise(hz * 11.0);
          c = mix(c, mix(hor * 0.62, vec3(0.020, 0.028, 0.050), 0.42), smoothstep(farHill + e, farHill - e, h));
          float wood = 0.004 + 0.020 * noise(hz * 5.3 - uSeed) + 0.0035 * noise(hz * 95.0) + 0.0018 * noise(hz * 260.0);
          vec3 low = mix(hor * 0.62, vec3(0.012, 0.018, 0.026), 0.55 * smoothstep(-0.03, 0.012, h));
          c = mix(c, low, smoothstep(wood + e, wood - e, h));
          vec2 town = vec2(atan(hz.x, hz.y) * 210.0, h * 330.0);
          float light = step(0.955, hash(floor(town))) * step(0.52, noise(hz * 7.0 + 3.0));
          c += vec3(0.75, 0.46, 0.20) * light * smoothstep(0.42, 0.10, length(fract(town) - 0.5)) * step(h, wood - 0.003) * step(-0.004, h);

          c += (hash(gl_FragCoord.xy * 0.37) - 0.5) / 420.0; // hides banding
          gl_FragColor = vec4(max(c, 0.0), 1.0);
          ${OUT}
        }`,
    }),
  )
  mesh.frustumCulled = false
  mesh.renderOrder = 9
  return mesh
}

/** What the paint reflects: this dusk, and rows of floodlights. */
export function lightRig(azimuth: number): THREE.Scene {
  const s = new THREE.Scene()
  s.background = new THREE.Color(0x121a2a)
  const strip = (w: number, h: number, x: number, y: number, z: number, r: number, g: number, b: number) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(r, g, b), side: THREE.DoubleSide }))
    m.position.set(x, y, z)
    m.lookAt(0, 0, 0)
    s.add(m)
  }
  const sn = Math.sin(azimuth)
  const cs = Math.cos(azimuth)
  // Glow low on one side, blue sky low on the other.
  strip(22, 3.2, sn * 10, 1.3, cs * 10, 3.4, 1.8, 1.0)
  strip(22, 2.4, -sn * 10, 1.6, -cs * 10, 0.7, 0.95, 1.5)
  strip(9, 9, 0, 11, 0, 0.8, 1, 1.5)
  strip(3, 12, -6, 7, 0, 7, 7.2, 7.4)
  strip(3, 12, 6, 7, 0, 7, 7.2, 7.4)
  strip(12, 1.6, 0, 5, -9, 4, 4.1, 4.3)
  strip(12, 1.6, 0, 5, 9, 4, 4.1, 4.3)
  return s
}
