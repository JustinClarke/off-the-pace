// Static captured example answer for the home page. NOT live: nothing here is fetched or generated at runtime.
//
// Source cards (published parquet app/public/data/assistant/cards/2023.parquet, data_version ee4a05bc6dd805b2):
//   race.teammate_gap:2023_20:VER  label "computed", -0.617 s/lap vs PER, n = 59 paired laps,
//                                  interval -0.836 to -0.320 (an approximate range, not called a 95% interval here)
//   race.result:2023_20:VER        label "measured", "P1 from grid P1 (Finished, 25 pts)"
// Race: 2023 Sao Paulo Grand Prix (race_id 2023_20).
//
// Update after re-export (make app-data): the tyre-adjusted value will differ. The published card predates the
// tyre adjustment, so the answer text deliberately does not mention one.
// exampleAnswer.test.ts checks these numbers against the parquet when AX04_DATA_DIR is set.

/** Fan-facing label vocabulary: "Observed" = read straight from timing data; "Estimate" = calculated comparison. */
export type ExampleLabel = 'Observed' | 'Estimate'

export interface ExampleSource {
  id: string
  /** The label the published card carries. */
  cardLabel: 'measured' | 'computed'
  label: ExampleLabel
  /** What the card says, as published. */
  display: string
}

export const EXAMPLE_DATA_VERSION = 'ee4a05bc6dd805b2'

export const EXAMPLE_QUESTION = 'Was Verstappen faster than Pérez at the 2023 São Paulo Grand Prix?'

export const EXAMPLE_SOURCES: Record<'gap' | 'result', ExampleSource> = {
  gap: {
    id: 'race.teammate_gap:2023_20:VER',
    cardLabel: 'computed',
    label: 'Estimate',
    display: '-0.617 s/lap vs PER (median of 59 paired laps), approximate range -0.836 to -0.320',
  },
  result: {
    id: 'race.result:2023_20:VER',
    cardLabel: 'measured',
    label: 'Observed',
    display: 'P1 from grid P1 (Finished, 25 pts)',
  },
}

/** Raw card values the displayed text is derived from (the test compares these to the parquet). */
export const EXAMPLE_FACTS = {
  gap: { value: -0.617, teammate: 'PER', n: 59, intervalLow: -0.836, intervalHigh: -0.32 },
  result: { position: 1, grid: 1 },
} as const

export type AnswerPiece =
  | { kind: 'text'; text: string }
  | { kind: 'chip'; text: string; source: keyof typeof EXAMPLE_SOURCES }

export const EXAMPLE_ANSWER: AnswerPiece[] = [
  { kind: 'text', text: 'On ' },
  { kind: 'chip', text: '59', source: 'gap' },
  { kind: 'text', text: ' comparable clean laps, Max Verstappen was ' },
  { kind: 'chip', text: '0.62', source: 'gap' },
  {
    kind: 'text',
    text: ' seconds per lap quicker than Sergio Pérez. Traffic can affect this comparison, so treat it as an estimate, not a pure driver-skill score. He won the race from pole (',
  },
  { kind: 'chip', text: 'P1', source: 'result' },
  { kind: 'text', text: ' from grid P1).' },
]

export const LABEL_LEGEND =
  'Observed = read straight from timing data. Estimate = calculated comparison or model output, not a pure skill score.'
