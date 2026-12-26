// Always says where the rival is and by how much: on the car while it is in view, at the edge of the picture when it is not.
import * as THREE from 'three'
import { clamp, damp, lerp, smoothstep } from './math'
import type { CarState } from './motion'
import { rivalGap, type Versus } from './versus'

const EDGE = 12
const H = 30

export class RivalTag {
  private readonly el = document.createElement('div')
  private readonly gap = document.createElement('span')
  private readonly arrow = document.createElement('i')
  private readonly v = new THREE.Vector3()
  private text = ''
  private width = 0
  private pinned: boolean | null = null
  /** Centre and bottom edge of the tag, in pixels. */
  x = 0
  y = 0

  /** @param clear pixels taken by something else: the top right corner, and a strip at the bottom. */
  constructor(host: HTMLElement, label: string, color: string, private readonly clear: Versus['clear']) {
    this.el.className = 'rp-ob-rival'
    this.el.style.setProperty('--tone', color)
    const name = document.createElement('b')
    name.textContent = label
    this.arrow.setAttribute('aria-hidden', 'true')
    this.el.append(this.arrow, name, this.gap)
    host.append(this.el)
  }

  get w() {
    return this.width
  }

  /** @param me the viewer's car. @param real seconds since the last frame, 0 after a jump. */
  update(cam: THREE.PerspectiveCamera, me: CarState, c: CarState, gap: number, w: number, h: number, real: number) {
    const text = rivalGap(gap)
    if (text !== this.text) {
      this.gap.textContent = this.text = text
      this.width = 0
    }
    if (!this.width) this.width = this.el.offsetWidth || 150
    const half = this.width / 2 + EDGE
    const far = Math.hypot(c.x - cam.position.x, c.z - cam.position.z)
    const v = this.v.set(c.x, c.y + 1.35 + far * 0.014, c.z).applyMatrix4(cam.matrixWorldInverse)
    const beside = v.x
    const ahead = -v.z
    let px = -1
    let py = -1
    if (ahead > 0.5) {
      v.applyMatrix4(cam.projectionMatrix)
      px = (v.x * 0.5 + 0.5) * w
      py = (0.5 - v.y * 0.5) * h
    }
    const pin = px < 0 || px > w || py < 0 || py > h
    if (pin) {
      // From the foot of the picture for a car behind, up its side as the car draws alongside and past.
      const k = smoothstep(-3, 4, ahead)
      px = lerp(w / 2 + clamp(beside / 8, -1, 1) * w * 0.3, beside < 0 ? 0 : w, k)
      py = lerp(h, h * 0.42, k)
    }
    px = clamp(px, half, w - half)
    py = clamp(py, H + EDGE + (px + half > w - this.clear.w ? this.clear.h : 0), h - this.clear.foot())
    const tau = real > 0 && this.pinned !== null ? (pin || this.pinned ? 0.1 : 0) : 0
    this.x = damp(this.x, px, tau, real)
    this.y = damp(this.y, py, tau, real)
    if (pin !== this.pinned) this.el.dataset.pinned = String((this.pinned = pin))
    if (pin) {
      // As seen from your own car, not from the camera behind it: up the page is ahead of you.
      const dx = c.x - me.x
      const dz = c.z - me.z
      const s = Math.sin(me.yaw)
      const k = Math.cos(me.yaw)
      this.arrow.style.transform = `rotate(${Math.atan2(dz * s - dx * k, dx * s + dz * k).toFixed(2)}rad)`
    }
    this.el.style.transform = `translate3d(${this.x.toFixed(1)}px,${this.y.toFixed(1)}px,0) translate(-50%,-100%)`
  }

  dispose() {
    this.el.remove()
  }
}
