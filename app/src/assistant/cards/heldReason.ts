// A held card's published held_reason is written for developers ("PIT_CALL_REPRODUCTION_RATE, held until AX-18: ...",
// ticket ids, instructions, figures that are not published). It must not reach the model or the fan: both get one of
// the sentences below, chosen by the card's kind. Each sentence says the figure is not available yet, names no internal
// work (the HELD_CARD_WORDING rule), carries no digit and no code, and fits the model projection's 64-character `why`.

export type HeldGroup = 'pit' | 'ml' | 'wake' | 'other'

export const HELD_SENTENCE = {
  pit: 'Pit-call results are not available yet.',
  ml: 'Model predictions are not available yet.',
  wake: 'Not available yet.',
  traffic: 'Traffic cost is not available yet.',
  ghost: 'Ghost-car pace is not available yet.',
  survival: 'Lower bound only, not available yet.',
  other: 'Not available yet.',
} as const

/** Which group a held kind belongs to. The kind decides; the raw reason is read only for a kind not listed here. */
export function heldGroup(kind: string, raw = ''): HeldGroup {
  if (kind.startsWith('pit_strategy.')) return 'pit'
  if (kind.startsWith('ml.')) return 'ml'
  if (/^(constructor_|counterfactual_|data_quality\.|dirty_air\.|driver_|ghost_race\.|hidden_performance\.|lap_waterfall\.|party_mode\.|race_driver\.|race_lost\.|season_driver\.|sector_decomposition\.|tyre_cliff_survival\.|wet_race\.)/.test(kind)) return 'wake'
  if (/pit[- ]call/i.test(raw)) return 'pit'
  if (/ML redo/i.test(raw)) return 'ml'
  if (/wake[- ]calibration|dirty[- ]air/i.test(raw)) return 'wake'
  return 'other'
}

/** The one sentence the model and the drawer get for a held card or kind. */
export function plainHeldReason(kind: string, raw = ''): string {
  const group = heldGroup(kind, raw)
  if (group !== 'wake') return HELD_SENTENCE[group]
  if (kind.startsWith('dirty_air.')) return HELD_SENTENCE.traffic
  if (kind.startsWith('ghost_race.') || kind.startsWith('counterfactual_')) return HELD_SENTENCE.ghost
  if (kind.startsWith('tyre_cliff_survival.')) return HELD_SENTENCE.survival
  return HELD_SENTENCE.wake
}

/** The same card with its held reason replaced (live cards are returned as they are). */
export function withPlainHeldReason<T extends { kind: string; status?: string; held_reason: string | null }>(card: T): T {
  if (!card.held_reason) return card
  return { ...card, held_reason: plainHeldReason(card.kind, card.held_reason) }
}

/** The pit sentence system.md asks for, word for word (a test keeps them in step). */
export const PIT_SENTENCE = "The pit-call method matches the team's real call only about a third of the time, so this is not a verdict."
