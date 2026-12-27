// @vitest-environment node
// The table against the real plans. To write it again after a change to the car, the coach or the data, from app/:
//   PLAN_TIMES=write npx vitest run src/features/drive/core/__tests__/planTimes.test.ts
// The coached driver on every road, about 15 seconds:
//   TARGET_SURVEY=1 npx vitest run src/features/drive/core/__tests__/planTimes.test.ts --silent=false --disable-console-intercept
import { existsSync, readdirSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { drivePupil } from '../../coach/__tests__/pupil'
import { createCoach } from '../../coach'
import { loadTrack } from '../../physics/__tests__/autopilot'
import { PLAN_TIMES } from '../planTimes'
import { medalFor, planTime, targetsFrom } from '../targets'

const DATA = resolve(__dirname, '../../../../../public/data/drive')
const FILE = resolve(__dirname, '../planTimes.ts')
const REDO = 'PLAN_TIMES=write npx vitest run src/features/drive/core/__tests__/planTimes.test.ts'
const ids = existsSync(DATA) ? readdirSync(DATA).filter((x) => /^\d{4}_\d+$/.test(x) && existsSync(`${DATA}/${x}/track.json`)).sort((a, b) => a.localeCompare(b, 'en', { numeric: true })) : []
const timeOf = (id: string) => planTime(createCoach(loadTrack(id)).plan)
/** Seconds. Another machine's arithmetic may differ in the last place; a changed plan differs by far more. */
const SAME = 0.005

describe('plan times', () => {
  it.runIf(ids.length && process.env.PLAN_TIMES === 'write')('writes the table', () => {
    const rows = ids.map((id) => `  '${id}': ${timeOf(id)},`)
    writeFileSync(FILE, `// The coach plan's own lap on each track, seconds. For the list of tracks, where no plan is loaded; a loaded track uses its own.\n// Written by a test, from app/: ${REDO}\nexport const PLAN_TIMES: Record<string, number> = {\n${rows.join('\n')}\n}\n`)
  })

  it.runIf(ids.length && process.env.PLAN_TIMES !== 'write')('match the plans', () => {
    const wrong = ids.flatMap((id) => {
      const now = timeOf(id)
      return Math.abs(now - (PLAN_TIMES[id] ?? NaN)) <= SAME ? [] : [`${id}: table ${PLAN_TIMES[id] ?? 'has none'}, plan ${now}`]
    })
    expect(wrong, `core/planTimes.ts is out of date. From app/: ${REDO}`).toEqual([])
    expect(Object.keys(PLAN_TIMES).filter((id) => !ids.includes(id)), 'tracks in the table that are not in the data').toEqual([])
  }, 60000)

  // One fast and one slow road every time; the rest on request.
  const roads = process.env.TARGET_SURVEY ? ids : ids.filter((id) => id === '2023_16' || id === '2025_8')
  it.runIf(roads.length)('a driver who only follows the coach earns bronze', () => {
    const missed: string[] = []
    for (const id of roads) {
      const r = drivePupil(loadTrack(id))
      const planS = timeOf(id)
      const medal = medalFor(targetsFrom(planS), r.time)
      if (process.env.TARGET_SURVEY) console.info(`${id} plan ${planS.toFixed(3)} coached ${r.time.toFixed(3)} x${(r.time / planS).toFixed(4)} ${medal ?? 'none'}, off the road ${r.offs}`)
      if (!medal || r.offs) missed.push(`${id}: ${r.time.toFixed(3)} against a plan of ${planS}, off the road ${r.offs} times`)
    }
    expect(missed).toEqual([])
  }, 600000)
})
