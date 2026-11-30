import { describe, it, expect } from 'vitest'
import { recoveryTakeaway } from './fanTakeaway'
import type { RecoveryRow } from './queries'

const row = (compound: string, rate: number, laps = 1000): RecoveryRow => ({
  compound, post_cliff_laps: laps, judged_laps: laps, recovery_rate_pct: rate, avg_recovery_prob_pct: 25, avg_surface_bulk_ratio: 0.4, avg_thermal_s: 0.1,
})

describe('recoveryTakeaway', () => {
  it('empty', () => {
    expect(recoveryTakeaway([]).headline).toMatch(/no worn-tyre laps/)
  })

  it('thin: no tyre has enough laps', () => {
    const t = recoveryTakeaway([row('HARD', 61, 20), row('SOFT', 40, 30)])
    expect(t.thin).toBe(true)
    expect(t.headline).toBe('Too few worn-tyre laps to name a tyre. Hards look highest so far, at 61%.')
  })

  it('tie on the whole percent shown', () => {
    const t = recoveryTakeaway([row('HARD', 48.4), row('MEDIUM', 47.6), row('SOFT', 40)])
    expect(t.headline).toBe('Hards and Mediums picked their pace back up equally often: 48% of worn-tyre laps.')
    expect(t.detail).toContain('within 8 percentage points of each other')
  })

  it('single eligible tyre', () => {
    expect(recoveryTakeaway([row('HARD', 44), row('SOFT', 60, 10)]).headline).toBe(
      'Only Hards have enough laps to judge: pace picked back up on 44% of them.',
    )
  })

  it('clear leader', () => {
    const t = recoveryTakeaway([row('SOFT', 41), row('HARD', 48)])
    expect(t.headline).toBe('Hards were the most likely to pick their pace back up: 48% of worn-tyre laps.')
    expect(t.detail).toContain('Any quicker lap counts')
    expect(t.detail).not.toContain('Of Soft, Medium and Hard')
  })

  it('names no winner when the tyres are only a few points apart', () => {
    const t = recoveryTakeaway([row('HYPERSOFT', 53, 194), row('ULTRASOFT', 45), row('MEDIUM', 43), row('SOFT', 41)])
    expect(t.headline).toBe('No tyre clearly stands out: pace picked back up on 41% to 45% of worn-tyre laps.')
    expect(t.detail).toContain('Ultrasofts are highest, at 45%.')
    expect(t.detail).toContain('Of Soft, Medium and Hard, Mediums are highest, at 43%.')
    expect(t.detail).toContain('Hypersofts show 53%, but from only 194 laps')
  })

  it('retired tyre leads by a wider margin, a thinner one is higher: both are explained', () => {
    const t = recoveryTakeaway([row('HYPERSOFT', 63, 194), row('ULTRASOFT', 55), row('MEDIUM', 43), row('SOFT', 41)])
    expect(t.headline).toMatch(/^Ultrasofts were the most likely/)
    expect(t.detail).toContain('Of Soft, Medium and Hard, Mediums are highest, at 43%.')
    expect(t.detail).toContain('Hypersofts show 63%, but from only 194 laps')
  })

  it('all level', () => {
    expect(recoveryTakeaway([row('SOFT', 41), row('HARD', 41)]).detail).toContain('comes out the same')
  })
})
