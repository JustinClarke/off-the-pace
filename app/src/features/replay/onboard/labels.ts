// Text floating over the scene: the cars around you, and corner numbers from the air. Plain DOM, so it stays sharp,
// readable by a screen reader and clickable. Elements are pooled and only touched when something changes.
import * as THREE from 'three'

interface Chip {
  el: HTMLElement
  text: HTMLElement
  sub: HTMLElement
  on: boolean
  label: string
  detail: string
  tone: string
}

interface Box { x: number; y: number; w: number; h: number }

export class Labels {
  private readonly cars: Chip[] = []
  private readonly corners: Chip[] = []
  private readonly notes: Chip[] = []
  private readonly taken: Box[] = []
  private boxes = 0
  private carN = 0
  private cornerN = 0
  private noteN = 0
  private readonly v = new THREE.Vector3()
  private w = 1
  private h = 1
  private cam: THREE.PerspectiveCamera | null = null

  constructor(
    private readonly host: HTMLElement,
    maxCars: number,
    maxCorners: number,
    onPick: (code: string) => void,
    maxNotes = 0,
  ) {
    for (let i = 0; i < maxCars; i++) this.cars.push(this.chip('button', 'rp-ob-car', onPick))
    for (let i = 0; i < maxCorners; i++) this.corners.push(this.chip('div', 'rp-ob-corner'))
    for (let i = 0; i < maxNotes; i++) this.notes.push(this.chip('div', 'rp-ob-note'))
    for (let i = 0; i < maxCars + maxCorners + maxNotes + 2; i++) this.taken.push({ x: 0, y: 0, w: 0, h: 0 })
  }

  private chip(tag: 'button' | 'div', cls: string, onPick?: (code: string) => void): Chip {
    const el = document.createElement(tag)
    el.className = cls
    el.hidden = true
    const text = document.createElement('b')
    const sub = document.createElement('span')
    el.append(text, sub)
    const c: Chip = { el, text, sub, on: false, label: '', detail: '', tone: '' }
    if (el instanceof HTMLButtonElement) {
      el.type = 'button'
      el.tabIndex = -1 // The timing tower is the keyboard route; these move.
      el.addEventListener('click', (e) => {
        e.stopPropagation()
        if (c.label) onPick?.(c.label)
      })
    }
    this.host.append(el)
    return c
  }

  begin(cam: THREE.PerspectiveCamera, w: number, h: number) {
    this.cam = cam
    this.w = w
    this.h = h
    this.boxes = this.carN = this.cornerN = this.noteN = 0
  }

  /** Reserve a place on screen, or say no if something more important is there. x, y = its centre. */
  claim(x: number, y: number, w: number, h: number): boolean {
    for (let i = 0; i < this.boxes; i++) {
      const b = this.taken[i]
      if (Math.abs(b.x - x) < (b.w + w) / 2 && Math.abs(b.y - y) < (b.h + h) / 2) return false
    }
    const b = this.taken[this.boxes]
    if (!b) return false
    this.boxes++
    b.x = x
    b.y = y
    b.w = w
    b.h = h
    return true
  }

  private put(c: Chip, x: number, y: number, z: number, label: string, detail: string, tone: string, w: number, h: number, fade: number): boolean {
    if (!this.cam || fade <= 0.05) return false
    const v = this.v.set(x, y, z).project(this.cam)
    if (v.z > 1 || v.z < -1) return false
    const px = (v.x * 0.5 + 0.5) * this.w
    const py = (0.5 - v.y * 0.5) * this.h
    if (px < w / 2 || px > this.w - w / 2 || py < h || py > this.h) return false
    if (!this.claim(px, py - h / 2, w + 6, h + 4)) return false
    if (c.label !== label) c.text.textContent = c.label = label
    if (c.detail !== detail) {
      c.sub.textContent = c.detail = detail
      c.sub.hidden = !detail
    }
    if (c.tone !== tone) c.el.style.setProperty('--tone', (c.tone = tone))
    c.el.style.transform = `translate3d(${px.toFixed(1)}px,${py.toFixed(1)}px,0) translate(-50%,-100%)`
    c.el.style.opacity = fade.toFixed(2)
    if (!c.on) c.el.hidden = !(c.on = true)
    return true
  }

  car(x: number, y: number, z: number, code: string, detail: string, tone: string, fade: number): boolean {
    const c = this.cars[this.carN]
    if (!c || !this.put(c, x, y, z, code, detail, tone, detail ? 104 : 50, 26, fade)) return false
    this.carN++
    return true
  }

  corner(x: number, y: number, z: number, text: string, fade: number) {
    const c = this.corners[this.cornerN]
    if (c && this.put(c, x, y, z, text, '', '', 34, 26, fade)) this.cornerN++
  }

  /** Words standing on the road. */
  note(x: number, y: number, z: number, text: string, detail: string, tone: string, w: number, fade: number) {
    const c = this.notes[this.noteN]
    if (c && this.put(c, x, y, z, text, detail, tone, w, 24, fade)) this.noteN++
  }

  end() {
    for (let i = this.carN; i < this.cars.length; i++) this.hide(this.cars[i])
    for (let i = this.cornerN; i < this.corners.length; i++) this.hide(this.corners[i])
    for (let i = this.noteN; i < this.notes.length; i++) this.hide(this.notes[i])
  }

  private hide(c: Chip) {
    if (c.on) c.el.hidden = !(c.on = false)
  }

  dispose() {
    for (const c of [...this.cars, ...this.corners, ...this.notes]) c.el.remove()
  }
}
