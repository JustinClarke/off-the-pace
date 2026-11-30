// Pins how a lap with no value is counted: runs the page's own SQL with duckdb-wasm's node build on a small fixture.
// @vitest-environment node
import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import path from 'node:path'
import { createDuckDB, NODE_RUNTIME, ConsoleLogger } from '@duckdb/duckdb-wasm/blocking'
import { workloadSql } from './queries'

const DIST = path.resolve(__dirname, '../../../node_modules/@duckdb/duckdb-wasm/dist')

type Db = Awaited<ReturnType<typeof createDuckDB>>
let db: Db
let conn: ReturnType<Db['connect']>

beforeAll(async () => {
  db = await createDuckDB(
    { mvp: { mainModule: path.join(DIST, 'duckdb-mvp.wasm'), mainWorker: path.join(DIST, 'duckdb-node-mvp.worker.cjs') },
      eh: { mainModule: path.join(DIST, 'duckdb-eh.wasm'), mainWorker: path.join(DIST, 'duckdb-node-eh.worker.cjs') } },
    new ConsoleLogger(),
    NODE_RUNTIME,
  )
  await db.instantiate()
  conn = db.connect()
})

afterAll(() => { conn?.close(); (db as { terminate?: () => void } | undefined)?.terminate?.() })

describe('driver workload', () => {
  it('leaves a lap with no push value or cliff reading out, instead of counting it as 0 or unflagged', () => {
    // AAA: 60 laps, 20 with push 0.3 and a flag, 20 with push 0.1 and no flag, 20 with neither reading.
    // BBB: 50 laps with neither reading at all.
    conn.query(`CREATE TABLE laps AS
      SELECT 'AAA' AS driver_id, 10 AS age_in_stint, 0.2 AS dirty_air_share_lap, true AS is_training_eligible,
             CASE WHEN i < 20 THEN 0.3 WHEN i < 40 THEN 0.1 END AS push_residual,
             CASE WHEN i < 20 THEN TRUE WHEN i < 40 THEN FALSE END AS cliff_candidate_flag
      FROM range(60) t(i)
      UNION ALL
      SELECT 'BBB', 10, 0.2, true, NULL, NULL FROM range(50)`)
    const rows = conn.query(workloadSql('laps')).toArray().map((r: { toJSON(): Record<string, unknown> }) => r.toJSON())
    expect(rows.map((r) => [r.driver_id, r.avg_push_residual, r.cliff_flag_pct, Number(r.total_laps)])).toEqual([
      ['AAA', 0.2, 50, 60],
      ['BBB', null, null, 50],
    ])
  })
})
