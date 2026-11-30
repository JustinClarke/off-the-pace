import { describe, it, expect } from 'vitest'
import { parseCard, isInSampleSeason } from './card'

describe('parseCard', () => {
  it('reads the nested shape (data.training_seasons)', () => {
    const c = parseCard({
      model_card: {
        version: 'v14',
        data: { training_seasons: [2018, 2025] },
        reproducibility: { dataset_fingerprint: 'abc' },
      },
    })
    expect(c).toEqual({ version: 'v14', datasetFingerprint: 'abc', trainingSeasons: [2018, 2025] })
  })
  it('accepts the flat legacy shape', () => {
    expect(parseCard({ model_card: { version: 'v1', training_seasons: [2020], dataset_fingerprint: 'x' } })?.trainingSeasons).toEqual([2020])
  })
  it('does not throw when training_seasons is missing', () => {
    const c = parseCard({ model_card: { version: 'v14' } })
    expect(c?.trainingSeasons).toBeNull()
    expect(isInSampleSeason(c, 2024, 2026)).toBe(true)
    expect(isInSampleSeason(c, 2026, 2026)).toBe(false)
  })
  it('returns null for junk', () => {
    expect(parseCard(null)).toBeNull()
    expect(parseCard({})).toBeNull()
  })
})
