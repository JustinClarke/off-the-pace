// Pins how a stint's cliff status is read: runs the page's own SQL with duckdb-wasm's node build, on a small fixture and
// on the published parquet.
// @vitest-environment node
import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import path from 'node:path'
import { createDuckDB, NODE_RUNTIME, ConsoleLogger, DuckDBDataProtocol } from '@duckdb/duckdb-wasm/blocking'
import { stintSummariesSql, type StintSummaryRow } from './queries'
import { summariseCompound } from './fanTakeaway'

const APP = path.resolve(__dirname, '../../..')
const DIST = path.join(APP, 'node_modules/@duckdb/duckdb-wasm/dist')

type Db = Awaited<ReturnType<typeof createDuckDB>>
let db: Db
let conn: ReturnType<Db['connect']>

function run(table: string, raceId: string, compound: string, season: number) {
  const stmt = conn.prepare(stintSummariesSql(table))
  const rows = stmt.query(raceId, compound, season).toArray().map((r: { toJSON(): object }) =>
    Object.fromEntries(Object.entries(r.toJSON()).map(([k, v]) => [k, typeof v === 'bigint' ? Number(v) : v])),
  ) as unknown as StintSummaryRow[]
  stmt.close()
  return rows
}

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

describe('stint cliff status', () => {
  it('reads the first lap past the cliff, and leaves a stint with no reading unknown', () => {
    conn.query(`CREATE TABLE laps AS
      SELECT stint_id, stint_id AS driver_id, CAST(lap AS BIGINT) AS lap_in_stint, passed AS cliff_onset_passed,
             deg AS expected_degradation_rate_s_per_lap, '2025_1' AS race_id, 'HARD' AS compound, 2025 AS race_year,
             'normal' AS anomaly_class, false AS is_rain_lap
      FROM (VALUES
        ('A', 1, FALSE, 0.1), ('A', 2, TRUE, 0.1), ('A', 3, TRUE, 0.1),
        ('B', 1, FALSE, 0.1), ('B', 2, FALSE, 0.1),
        ('C', 1, NULL, NULL), ('C', 2, NULL, NULL)
      ) t(stint_id, lap, passed, deg)`)
    expect(run('laps', '2025_1', 'HARD', 2025).map(r => [r.stint_id, r.stint_length, r.cliffed, r.cliff_lap, r.degradation_s === null])).toEqual([
      ['A', 3, true, 2, false],
      ['B', 2, false, null, false],
      ['C', 2, null, null, true],
    ])
  })

  it('counts the published 2022 Austrian GP hard stints without the unknown ones', () => {
    db.registerFileURL('cliff.parquet', path.join(APP, 'public/data/facts/fct_cliff_prediction_features/2022.parquet'), DuckDBDataProtocol.NODE_FS, false)
    conn.query(`CREATE VIEW published AS SELECT * FROM read_parquet('cliff.parquet')`)
    const rows = run('published', '2022_7', 'HARD', 2022)
    expect(summariseCompound('HARD', rows)).toMatchObject({ stints: 10, cliffed: 7, unknown: 11 })
    // A cliff lap is where the stint first passed the onset, not where it ended.
    const firstCliffLap = Math.min(...rows.filter(r => r.cliffed).map(r => r.cliff_lap!))
    expect(firstCliffLap).toBeLessThan(Math.min(...rows.filter(r => r.cliffed).map(r => r.stint_length)))
  })
})
