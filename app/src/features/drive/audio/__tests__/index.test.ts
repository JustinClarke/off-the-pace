import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { Cue } from '../../core/types'
import { createAudio } from '..'

let posted: string[]
let state: AudioContextState
let wakes: boolean
let ctxs: FakeContext[]
class FakeContext {
  onstatechange: (() => void) | null = null
  currentTime = 0
  destination = {}
  audioWorklet = { addModule: () => Promise.resolve() }
  constructor() { ctxs.push(this) }
  get state() { return state }
  set(s: AudioContextState) { state = s; this.onstatechange?.() }
  resume() { if (wakes) this.set('running'); return Promise.resolve() }
  suspend() { this.set('suspended'); return Promise.resolve() }
  close() { state = 'closed'; return Promise.resolve() }
  createGain() { return { gain: { value: 1, cancelScheduledValues() {}, setTargetAtTime() {} }, connect() {}, disconnect() {} } }
}
const cues = () => posted.filter((m) => m !== 'hush' && m !== 'stop')

beforeEach(() => {
  posted = []; ctxs = []; state = 'suspended'; wakes = true
  vi.useFakeTimers()
  vi.stubGlobal('AudioContext', FakeContext)
  vi.stubGlobal('AudioWorkletNode', function () {
    const p = new Map<string, { value: number }>()
    return { parameters: { get: (n: string) => p.get(n) ?? p.set(n, { value: 0 }).get(n) }, connect() {}, disconnect() {}, port: { postMessage: (m: string | { cue: string; at: number }) => posted.push(typeof m === 'string' ? m : `${m.cue}@${m.at}`), close() {} } }
  })
  URL.createObjectURL ??= () => ''
  URL.revokeObjectURL ??= () => {}
})
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals() })

const ALL: Cue[] = ['count', 'go', 'void', 'sector-faster', 'sector-slower', 'lap-best', 'lap-faster', 'lap-slower']

it('plays every cue while running', async () => {
  const a = createAudio()
  await a.start()
  ALL.forEach((c) => a.cue(c))
  expect(cues()).toEqual(ALL)
})
it('is silent and harmless before start, when suspended and when disposed', async () => {
  const a = createAudio()
  a.cue('go')
  await a.start()
  a.suspend(); a.cue('go'); vi.advanceTimersByTime(500); a.cue('count')
  await a.start()
  expect(cues()).toEqual([])
  a.dispose(); a.cue('lap-best'); await a.start(); a.suspend()
  expect(cues()).toEqual([])
})
it('a cue given while the sound card wakes plays then, but not if it is late', async () => {
  wakes = false
  const a = createAudio()
  await a.start()
  a.cue('count'); vi.advanceTimersByTime(80)
  expect(cues()).toEqual([])
  ctxs[0].set('running')
  expect(cues()).toEqual(['count'])
  state = 'suspended'
  a.cue('go'); vi.advanceTimersByTime(900); ctxs[0].set('running')
  expect(cues()).toEqual(['count'])
})
it('coach cues say when they were asked for, and are dropped, not kept, while the sound card sleeps', async () => {
  wakes = false
  const a = createAudio()
  await a.start()
  a.cue('count'); a.cue('coach-brake')
  ctxs[0].set('running')
  expect(cues()).toEqual(['count'])
  ctxs[0].currentTime = 12.5
  a.cue('coach-power')
  expect(cues()).toEqual(['count', 'coach-power@12.5'])
})
