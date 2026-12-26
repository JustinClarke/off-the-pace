// @vitest-environment node
// The long check, all roads: COACH_SURVEY=1 npx vitest run src/features/drive/coach/__tests__/survey.test.ts
import { readdirSync, existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { it } from 'vitest'
import { createCar, SPEC } from '../../physics'
import { lap, loadTrack, plan, smoothLine } from '../../physics/__tests__/autopilot'
import { createCoach } from '../index'
import { drivePupil, type Pupil } from './pupil'

const DATA = resolve(__dirname, '../../../../../public/data/drive')
const mode = process.env.COACH_SURVEY
const only = process.env.COACH_ONLY?.split(',')
const ids = existsSync(DATA) ? readdirSync(DATA).filter((x) => /^\d/.test(x) && (!only || only.includes(x))) : []

it.runIf(mode)('every road', () => {
  const kinds: Record<string, Pupil> = {
    plain: {}, fast: { arrive: 1.1 }, slow: { arrive: 0.9 }, early: { late: -0.4 }, right: { off: 1.2 }, left: { off: -1.2 }, slowfoot: { delay: 0.3, shake: 0.15, steps: 3 },
    latefoot: { late: 0.2 }, drs: { drs: true },
    noaids: { assists: { traction: 'off', abs: false, stability: false, autoGears: true } },
  }
  const use = mode === '1' ? Object.keys(kinds) : mode!.split(',')
  const sum = Object.fromEntries(use.map((k) => [k, { n: 0, stops: 0, warned: 0, time: 0, off: 0, stuck: 0, ch: 0, chMax: 0, fl: 0, over: 0, ratio: 0, worst: 0, brief: {} as Record<string, number>, back: {} as Record<string, number> }]))
  let auto = 0
  const kindsSeen: Record<string, Record<string, number>> = {}
  const power: number[] = []
  let slowest = 0
  for (const id of ids) {
    const t = loadTrack(id)
    createCoach(t)
    const a = performance.now()
    const coach = createCoach(t)
    const ms = performance.now() - a
    const p = coach.plan
    let ideal = 0
    for (let i = 0; i < p.n; i++) ideal += p.step / p.v[i]
    let row = `${id} build ${ms.toFixed(0)} ms, plan ${ideal.toFixed(1)}`
    slowest = Math.max(slowest, ms)
    if (process.env.COACH_AUTO) {
      const r = lap(createCar(t), t.model, plan(t.model, smoothLine(t.model), SPEC, 0.94), SPEC, false)
      auto = r.time
      row += `, autopilot ${r.time.toFixed(1)}${r.off ? ` off ${r.off.toFixed(1)}` : ''}`
    }
    const bad: string[] = []
    for (const k of use) {
      const r = drivePupil(t, kinds[k], !!process.env.COACH_LOG)
      row += ` | ${k} ${r.time.toFixed(1)} off ${r.offs}/${r.offS.toFixed(1)}s ch ${r.changes} fl ${r.flicker} min ${r.shortest.toFixed(2)} over ${r.over.toFixed(0)}`
      const z = sum[k]
      z.stops += r.stops
      z.warned += r.warned
      if (process.env.COACH_WARN) bad.push(`   unwarned: ${r.unwarned.join('; ')}`)
      for (const q of r.notes) { (kindsSeen[k] ??= {})[q.kind] = (kindsSeen[k][q.kind] ?? 0) + 1; if (k === 'plain' && q.powerM != null) power.push(q.powerM) }
      if (r.why.length) z.off += r.offs
      if (Number.isNaN(r.time)) z.stuck++
      else { z.n++; z.time += r.time; z.ch += r.changes; z.ratio += r.time / (auto || ideal); z.worst = Math.max(z.worst, r.time / (auto || ideal)) }
      z.chMax = Math.max(z.chMax, r.changes)
      z.fl += r.flicker
      z.over = Math.max(z.over, r.over)
      for (const x of r.brief) { const y = x.split(' ')[0]; z.brief[y] = (z.brief[y] ?? 0) + 1 }
      for (const x of r.back) { const y = x.split(' ')[0]; z.back[y] = (z.back[y] ?? 0) + 1 }
      if (process.env.COACH_BACK) bad.push(`   ${k} ${id}: ${[...r.back, ...r.brief].join('; ')}`)
      if (r.why.length) bad.push(`   ${k}: ${r.why.join('; ')}`)
      if (process.env.COACH_NOTES) bad.push(`   ${k}: ${r.notes.map((n) => `${n.corner.label.replace(/Turns? /, 'T')} ${n.kind} b${n.brakeM?.toFixed(0)} a${n.apexKmh.toFixed(0)} p${n.powerM?.toFixed(0)}`).join('; ')}`)
      for (const l of r.log) if (l.s > +(process.env.COACH_FROM ?? 0) && l.s < +(process.env.COACH_TO ?? 1e9)) bad.push(`${l.t.toFixed(1)}s ${l.s.toFixed(0)}m ${l.v.toFixed(0)}km/h ${l.phase} b${l.b.toFixed(2)} p${l.p.toFixed(2)} in ${l.inS.toFixed(2)}s ${l.inM.toFixed(0)}m ${l.label} | lat ${l.lat.toFixed(1)}/${l.line.toFixed(1)} plan v${l.pv.toFixed(0)} b${l.pb.toFixed(2)} p${l.pp.toFixed(2)} k${l.k.toFixed(4)} edge ${l.over.toFixed(0)} slip ${l.sf.toFixed(2)} ${l.sr.toFixed(2)}`)
    }
    if (process.env.COACH_ROWS || only) console.info([row, ...bad].join('\n'))
    else if (bad.length) console.info([id, ...bad].join('\n'))
  }
  power.sort((a, b) => a - b)
  console.info(JSON.stringify(kindsSeen), 'power m 5/50/95%', [0.05, 0.5, 0.95].map((q) => power[Math.floor(q * power.length)]?.toFixed(0)).join(' '))
  console.info(`slowest build ${slowest.toFixed(0)} ms`)
  for (const k of use) {
    const z = sum[k]
    console.info(`${k}: ${z.n} laps, ${z.stuck} stuck, warned ${z.warned}/${z.stops}, offs ${z.off}, x${(z.ratio / z.n).toFixed(3)} worst ${z.worst.toFixed(3)}, changes ${(z.ch / z.n).toFixed(0)} most ${z.chMax}, flicker ${z.fl}, over ${z.over.toFixed(0)}, brief ${JSON.stringify(Object.fromEntries(Object.entries(z.brief).sort((a, b) => b[1] - a[1]).slice(0, 8)))} back ${JSON.stringify(z.back)}`)
  }
}, 600000)
