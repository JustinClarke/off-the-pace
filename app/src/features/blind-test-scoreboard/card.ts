export interface CardProvenance {
  version: string | null
  datasetFingerprint: string | null
  /** null when the card carries no usable training-seasons list. */
  trainingSeasons: number[] | null
}

/**
 * Pull provenance out of model_card.json. Current shape nests the fields
 * (data.training_seasons, reproducibility.dataset_fingerprint); the flat
 * legacy shape is still accepted. Never throws on missing fields.
 */
export function parseCard(raw: unknown): CardProvenance | null {
  const mc = (raw as { model_card?: Record<string, unknown> } | null)?.model_card
  if (!mc || typeof mc !== 'object') return null
  const data = mc.data as { training_seasons?: unknown } | undefined
  const repro = mc.reproducibility as { dataset_fingerprint?: unknown } | undefined
  const seasonsRaw = data?.training_seasons ?? mc.training_seasons
  const seasons = Array.isArray(seasonsRaw)
    ? seasonsRaw.filter((s): s is number => typeof s === 'number')
    : []
  const fp = repro?.dataset_fingerprint ?? mc.dataset_fingerprint
  return {
    version: typeof mc.version === 'string' ? mc.version : null,
    datasetFingerprint: typeof fp === 'string' ? fp : null,
    trainingSeasons: seasons.length ? seasons : null,
  }
}

export function isInSampleSeason(
  card: CardProvenance | null,
  season: number,
  holdout: number,
): boolean {
  return card?.trainingSeasons ? card.trainingSeasons.includes(season) : season < holdout
}
