import { describe, expect, it, vi } from 'vitest'
import { createClock } from '../clock'

function rig(t = 0) {
  let wall = 0
  let next: (() => void) | null = null
  const clock = createClock({
    tStart: -10, tEnd: 100, t, wallNow: () => wall,
    raf: (fn) => { next = fn; return 1 },
    caf: () => { next = null },
  })
  return { clock, advance: (ms: number) => { wall += ms; const f = next; next = null; f?.() }, pending: () => next != null }
}

describe('clock', () => {
  it('stands still until played, then follows wall time at its speed', () => {
    const { clock, advance } = rig(5)
    advance(1000)
    expect(clock.now()).toBe(5)
    clock.play()
    advance(1000)
    expect(clock.now()).toBeCloseTo(6)
    clock.setSpeed(10)
    advance(1000)
    expect(clock.now()).toBeCloseTo(16)
    clock.pause()
    advance(5000)
    expect(clock.now()).toBeCloseTo(16)
  })
  it('does not drift over many uneven frames', () => {
    const { clock, advance } = rig(0)
    const off = clock.onFrame(() => {})
    clock.play()
    for (let i = 0; i < 3000; i++) advance(i % 2 ? 11 : 22.4)
    expect(clock.now()).toBeCloseTo((3000 * 16.7) / 1000, 6)
    off()
  })
  it('clamps seeks and stops at the end', () => {
    const { clock, advance } = rig(0)
    clock.onFrame(() => {})
    clock.seek(-50)
    expect(clock.now()).toBe(-10)
    clock.seek(NaN)
    expect(clock.now()).toBe(-10)
    clock.seek(99)
    clock.play()
    advance(5000)
    expect(clock.now()).toBe(100)
    expect(clock.playing()).toBe(false)
  })
  it('gives every subscriber the same t, once per seek, and survives a seek inside a frame', () => {
    const { clock } = rig(0)
    const a: number[] = []
    const b: number[] = []
    clock.onFrame((t) => { a.push(t); if (t === 20) clock.seek(30) })
    clock.onFrame((t) => b.push(t))
    clock.seek(20)
    expect(a).toEqual([20, 30])
    expect(b).toEqual([20, 30])
  })
  it('stops asking for frames when nobody listens, and only reports real changes', () => {
    const { clock, pending } = rig(0)
    const changed = vi.fn()
    clock.onChange(changed)
    const off = clock.onFrame(() => {})
    expect(pending()).toBe(true)
    off()
    expect(pending()).toBe(false)
    clock.pause()
    clock.setSpeed(1)
    expect(changed).not.toHaveBeenCalled()
    clock.play()
    expect(changed).toHaveBeenCalledTimes(1)
  })
})
