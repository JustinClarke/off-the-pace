import type { CornerPhaseRow } from './queries'

export interface CornerPhaseResult {
  /** null when there is no skill index to rank on */
  rank: number | null
  driver_id: string
  braking_skill_s: number | null
  mid_corner_skill_s: number | null
  exit_skill_s: number | null
  braking_skill_z: number | null
  mid_corner_skill_z: number | null
  exit_skill_z: number | null
  corner_skill_index: number | null
  mapped_corners: number
}

const isNum = (v: number | null | undefined): v is number => typeof v === 'number' && Number.isFinite(v)

/** Query order (best index first); drivers with no index go last and take no rank. */
export function transform(rows: CornerPhaseRow[]): CornerPhaseResult[] {
  return [...rows]
    .sort((a, b) => Number(isNum(b.corner_skill_index)) - Number(isNum(a.corner_skill_index)))
    .map((r, i) => ({ rank: isNum(r.corner_skill_index) ? i + 1 : null, ...r }))
}

const fix = (v: number | null, digits: number) => (isNum(v) ? v.toFixed(digits) : '')

export function toCsvRows(results: CornerPhaseResult[]): Record<string, unknown>[] {
  return results.map(r => ({
    rank: r.rank ?? '',
    driver_id: r.driver_id,
    braking_skill_s: fix(r.braking_skill_s, 4),
    mid_corner_skill_s: fix(r.mid_corner_skill_s, 4),
    exit_skill_s: fix(r.exit_skill_s, 4),
    braking_skill_z: fix(r.braking_skill_z, 2),
    mid_corner_skill_z: fix(r.mid_corner_skill_z, 2),
    exit_skill_z: fix(r.exit_skill_z, 2),
    corner_skill_index: fix(r.corner_skill_index, 2),
    mapped_corners: r.mapped_corners,
  }))
}
