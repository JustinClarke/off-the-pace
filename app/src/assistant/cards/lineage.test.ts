// AX-07 lineage, class and caveat guards. Reads the saved lineage table
// (_roadmap/_ai-integration/_evidence/ax-07-lineage/lineage.json) and the live registry:
//   - every column a kind declares has a lineage row for its source table;
//   - a kind that can publish a value (class live, not held) is class T and reads no DA, TRAFFIC or
//     ML column; every AIR_STATE_FILTER kind has a filter-only (T-F) row, and every kind with a
//     T-F row carries AIR_STATE_FILTER;
//   - no kind uses the class 'T-F' (HD13 publishes it as T with the caveat), classesLive is ['T'];
//   - every caveat code a kind can emit is a policy.json rule;
//   - a kind's caveatColumns (read only to choose caveat codes) each have a lineage row; a non-T/T-F one
//     has permitted_use 'qualitative_caveat' and active policy_rules, and every caveat code the kind can
//     emit from it is one of them; its raw value never reaches the card (owner ruling 2026-11-28, Q5).
// @vitest-environment node
import { describe, it, expect, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

vi.mock('../../data/manifest', async (orig) => ({
  ...(await orig<typeof import('../../data/manifest')>()),
  loadManifest: async () => ({ version: 'test-version', generatedAt: '', tables: [], stats: { seasons_list: [] } }),
}))

const { registry, classesLive, heldReasonFor } = await import('./registry')
import policy from '../honesty/policy.json'

interface LineageRow {
  source: string
  column: string
  class: 'T' | 'T-F' | 'DA' | 'TRAFFIC' | 'ML'
  rule: string
  evidence: string
  kinds: string[]
  /** A non-T/T-F column a live kind may read only to choose qualitative caveat codes. */
  permitted_use?: string
  policy_rules?: string[]
}
const LINEAGE = join(import.meta.dirname, '../../../../_roadmap/_ai-integration/_evidence/ax-07-lineage/lineage.json')
const rows: LineageRow[] = JSON.parse(readFileSync(LINEAGE, 'utf8')).rows

const rowsFor = (mart: string | null, cols: string[]) => cols.map((c) => rows.find((r) => r.source === mart && r.column === c))

describe('AX-07 lineage table', () => {
  it('has a row for every column every kind declares, with class, rule and evidence', () => {
    for (const s of registry) {
      for (const [i, r] of rowsFor(s.source.mart, s.source.columns).entries()) {
        expect(r, `${s.kind}: no lineage row for ${s.source.mart}.${s.source.columns[i]}`).toBeTruthy()
        expect(r!.rule.length).toBeGreaterThan(10)
        expect(r!.evidence.length).toBeGreaterThan(5)
      }
    }
  })

  it('a kind that can publish a value is class T and reads no DA, TRAFFIC or ML column', () => {
    const live = registry.filter((s) => heldReasonFor(s) === null)
    expect(live.length).toBeGreaterThan(0)
    for (const s of live) {
      expect(s.class, s.kind).toBe('T')
      for (const r of rowsFor(s.source.mart, s.source.columns)) expect(['T', 'T-F'], `${s.kind} ${r!.column}`).toContain(r!.class)
    }
  })

  it('AIR_STATE_FILTER is carried exactly by the kinds with a filter-only row', () => {
    for (const s of registry.filter((k) => heldReasonFor(k) === null)) {
      const hasTF = rowsFor(s.source.mart, s.source.columns).some((r) => r!.class === 'T-F')
      const caveat = s.caveatRules.some((c) => c.code === 'AIR_STATE_FILTER')
      expect(caveat, s.kind).toBe(hasTF)
    }
  })

  it('race.teammate_gap is class T (no filter-only row) and carries TRAFFIC_IN_GAP, not AIR_STATE_FILTER', () => {
    const s = registry.find((k) => k.kind === 'race.teammate_gap')!
    expect(s.class).toBe('T')
    for (const r of rowsFor(s.source.mart, s.source.columns)) expect(r!.class, r!.column).toBe('T')
    const codes = s.caveatRules.map((c) => c.code)
    expect(codes).toContain('TRAFFIC_IN_GAP')
    expect(codes).not.toContain('AIR_STATE_FILTER')
  })

  it('held kinds keep a non-T lineage row or an explicit held reason', () => {
    for (const s of registry.filter((k) => heldReasonFor(k) !== null)) {
      const cls = rowsFor(s.source.mart, s.source.columns).map((r) => r!.class)
      expect(Boolean(s.held) || cls.some((c) => c !== 'T' && c !== 'T-F'), s.kind).toBe(true)
    }
  })
})

describe('AX-07 caveat-only columns (TRAFFIC under Q5)', () => {
  const rules = (policy as { rules: { code: string; status: string }[] }).rules

  it('every caveatColumns entry has a lineage row; a non-T column is permitted_use qualitative_caveat with active rules covering every code', () => {
    const withCaveatCols = registry.filter((s) => (s.caveatColumns ?? []).length > 0)
    expect(withCaveatCols.map((s) => s.kind)).toContain('race.teammate_gap')
    for (const s of withCaveatCols) {
      for (const col of s.caveatColumns!) {
        const r = rows.find((x) => x.source === s.source.mart && x.column === col)
        expect(r, `${s.kind}: no lineage row for caveat column ${col}`).toBeTruthy()
        expect(s.source.columns, `${s.kind}: ${col} must not be a carried source column`).not.toContain(col)
        if (['T', 'T-F'].includes(r!.class)) continue
        expect(r!.permitted_use, `${s.kind} ${col}`).toBe('qualitative_caveat')
        expect(r!.kinds, `${col} lineage kinds`).toContain(s.kind)
        expect(r!.policy_rules?.length, `${col} policy_rules`).toBeGreaterThan(0)
        for (const code of r!.policy_rules!) expect(rules.find((p) => p.code === code)?.status, `${col}: ${code}`).toBe('active')
        // every caveat code the kind can emit, other than the ones its T columns give, comes from this column
        const traffic = s.caveatRules.map((c) => c.code).filter((c) => /TRAFFIC_(IMBALANCE|UNMEASURED)/.test(c))
        expect(traffic.sort(), `${s.kind}`).toEqual([...r!.policy_rules!].sort())
      }
    }
  })

  it('no live kind carries a TRAFFIC, DA or ML column in source.columns; the traffic exposure counts have no kind', () => {
    for (const s of registry.filter((k) => heldReasonFor(k) === null)) {
      for (const r of rowsFor(s.source.mart, s.source.columns)) expect(['T', 'T-F'], `${s.kind} ${r!.column}`).toContain(r!.class)
    }
    for (const col of ['n_own_traffic_teammate_clear', 'n_own_clear_teammate_traffic', 'n_pairs_traffic_unknown', 'gap_excl_traffic_discordant_s']) {
      const r = rows.find((x) => x.source === 'mart_race_driver_summary' && x.column === col)!
      expect(r.class, col).toBe('TRAFFIC')
      expect(r.kinds, col).toEqual([])
    }
  })
})

describe('AX-07 class guard', () => {
  it("classesLive is ['T'] and no kind is registered as T-F", () => {
    expect(classesLive).toEqual(['T'])
    for (const s of registry) expect(s.class, s.kind).not.toBe('T-F')
  })

  it('DA, TRAFFIC and ML kinds only ever publish held', () => {
    for (const s of registry.filter((k) => k.class !== 'T')) expect(heldReasonFor(s), s.kind).toBeTruthy()
  })

  it('every caveat code a kind can emit is a policy.json rule code', () => {
    const codes = new Set((policy as { rules: { code: string }[] }).rules.map((r) => r.code))
    for (const s of registry) for (const c of s.caveatRules) expect(codes.has(c.code), `${s.kind}: ${c.code}`).toBe(true)
  })

  it('no kind reads a dirty-air, residual or component column', () => {
    const bad = /dirty_air|residual|_component_s|total_explained|theta_air|share_lap|gap_ahead/
    for (const s of registry.filter((k) => heldReasonFor(k) === null)) {
      for (const c of s.source.columns) expect(c, s.kind).not.toMatch(bad)
    }
  })
})
