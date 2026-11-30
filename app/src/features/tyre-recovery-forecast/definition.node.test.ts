// Pins what counts as a tyre "recovery": runs the page's own SQL with duckdb-wasm's node build, on a small fixture and
// on the published parquet, and checks the written copy states the same numbers.
// @vitest-environment node
import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { createDuckDB, NODE_RUNTIME, ConsoleLogger, DuckDBDataProtocol } from '@duckdb/duckdb-wasm/blocking'
import { RECOVERY_SQL, type RecoveryRow } from './queries'
import { unjudged } from './transform'

const APP = path.resolve(__dirname, '../../..')
const DIST = path.join(APP, 'node_modules/@duckdb/duckdb-wasm/dist')
const TABLE = 'int_tyre_surface_vs_bulk_decoupling'

type Db = Awaited<ReturnType<typeof createDuckDB>>
let db: Db
let conn: ReturnType<Db['connect']>

const run = () =>
  conn.query(RECOVERY_SQL).toArray().map((r: { toJSON(): object }) =>
    Object.fromEntries(Object.entries(r.toJSON()).map(([k, v]) => [k, typeof v === 'bigint' ? Number(v) : v])),
  ) as unknown as RecoveryRow[]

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

describe('recovery definition', () => {
  it('leaves a lap with no observed outcome out of the rate instead of counting it as no recovery', () => {
    conn.query(`CREATE OR REPLACE TABLE ${TABLE} AS
      SELECT compound, recovery_flag, laps_past_cliff, 0.25 AS recovery_probability, 0.4 AS surface_bulk_ratio,
             0.1 AS thermal_attribution_s
      FROM (VALUES
        ('SOFT', TRUE, 1.0), ('SOFT', FALSE, 2.0), ('SOFT', NULL, 3.0), ('SOFT', NULL, 4.0),
        ('SOFT', TRUE, 0.0),            -- not past the cliff
        ('HARD', NULL, 1.0),            -- nothing observable
        ('WET', TRUE, 1.0), ('INTERMEDIATE', TRUE, 1.0)
      ) t(compound, recovery_flag, laps_past_cliff)`)
    expect(run().map((r) => [r.compound, r.post_cliff_laps, r.judged_laps, r.recovery_rate_pct])).toEqual([
      ['HARD', 1, 0, null],
      ['SOFT', 4, 2, 50],
    ])
    conn.query(`DROP TABLE ${TABLE}`)
  })

  // If a data re-export changes these, update the methodology and the docs page with the new figures.
  it('gives the published figures that the methodology and docs page state', () => {
    const file = path.join(APP, 'public/data/intermediates', `${TABLE}.parquet`)
    db.registerFileURL(`${TABLE}.parquet`, file, DuckDBDataProtocol.NODE_FS, false)
    conn.query(`CREATE VIEW ${TABLE} AS SELECT * FROM read_parquet('${TABLE}.parquet')`)
    const rows = run()
    expect(Object.fromEntries(rows.map((r) => [r.compound, r.recovery_rate_pct]))).toEqual({
      HARD: 45.6, HYPERSOFT: 64.2, MEDIUM: 50.5, SOFT: 49.6, SUPERSOFT: 46, ULTRASOFT: 50.7,
    })
    expect(rows.find((r) => r.compound === 'HYPERSOFT')?.judged_laps).toBe(159)
    expect(unjudged(rows)).toEqual({ laps: 4414, of: 37420, pct: 11.8 })

    for (const copy of ['src/features/tyre-recovery-forecast/methodology.tsx', '../docs/app/tyre-recovery-forecast.mdx']) {
      const text = readFileSync(path.join(APP, copy), 'utf8').replace(/\s+/g, ' ')
      for (const figure of ['Soft 49.6%', 'Medium 50.5%', 'Hard 45.6%', 'Ultrasoft 50.7%', 'Supersoft 46.0%', 'Hypersoft 64.2%', '4,414 of 37,420', '11.8%', '159 judged laps', 'next lap alone when there is no second']) {
        expect(text, `${copy}: ${figure}`).toContain(figure)
      }
      expect(text, copy).not.toMatch(/58\s*[–-]\s*64/)
    }
  })
})
