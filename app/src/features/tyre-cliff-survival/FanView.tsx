// Fan view of the tyre cliff page: answer, how far each stint ran against the expected cliff, then the caveats.
import { useQueries } from '@tanstack/react-query'
import { getRegisteredQuery } from '../../data/hooks/useQuery'
import { FanSection, InfoDisclosure, RankedBars, StatTiles, Takeaway, plural, useDriverNames, type BarItem, type Stat } from '../../ui/fan'
import { useFavouriteDriver } from '../../state/favouriteDriver'
import { formatOnsetRange, paramNoteLabel, paramSourceNote } from '../shared/cliffEstimate'
import type { CompoundProfileRow, StintSummaryRow } from './queries'
import type { SurvivalTransformResult } from './transform'
import { MIN_STINTS, summariseCompound, survivalTakeaway, type CompoundSurvival } from './fanTakeaway'
import { compoundName, fanCompoundColor } from './fanCompounds'

interface Props {
  result: SurvivalTransformResult
  profile: CompoundProfileRow | null
  raceId: string
  season: number
  /** Every compound the race has stints for, as listed in the compound picker. */
  compounds: string[]
}

/** The stint summaries of every compound in the race, through the page's own query (same cache key). */
function useCompoundSummaries(raceId: string, season: number, compounds: string[]): CompoundSurvival[] {
  const results = useQueries({
    queries: compounds.map((compound) => {
      const params = { race_id: raceId, compound, season }
      return {
        queryKey: ['tyre-cliff-survival.stints', params],
        queryFn: () => getRegisteredQuery<typeof params, StintSummaryRow[]>('tyre-cliff-survival.stints')!(params),
        staleTime: 5 * 60 * 1000,
      }
    }),
  })
  return results.flatMap((r, i) => (r.data ? [summariseCompound(compounds[i], r.data)] : []))
}

function tile(c: CompoundSurvival): Stat {
  const thin = c.stints < MIN_STINTS
  return {
    label: compoundName(c.compound),
    value: thin ? 'Too few' : `${c.cliffed} of ${c.stints}`,
    hint: [
      thin ? `only ${plural(c.stints, 'stint')}` : 'stints ran past the cliff (estimate)',
      c.unknown ? `${c.unknown} more unknown` : '',
    ].filter(Boolean).join('; '),
    tone: thin ? 'warn' : undefined,
  }
}

export default function SurvivalFanView({ result, profile, raceId, season, compounds }: Props) {
  const others = useCompoundSummaries(raceId, season, compounds)
  const names = useDriverNames()
  const { isFavourite } = useFavouriteDriver()
  const selected = summariseCompound(result.compound, [
    ...result.stintObservations.map((s) => ({ stint_length: s.endLap, cliffed: s.cliffed })),
    ...result.unknownStints.map((s) => ({ stint_length: s.endLap, cliffed: null })),
  ])
  // The selected compound always comes from the page's result; the rest fill in as their queries land.
  const all = [...others.filter((c) => c.compound !== result.compound), selected]
    .sort((a, b) => compounds.indexOf(a.compound) - compounds.indexOf(b.compound))
  const t = survivalTakeaway(result.compound, all, result.cliffOnset)
  const name = compoundName(result.compound)
  const color = fanCompoundColor(result.compound)
  const onset = result.cliffOnset
  const severityNote = paramNoteLabel(paramSourceNote(profile?.severity_source))
  const gradientNote = paramNoteLabel(paramSourceNote(profile?.gradient_source))
  const tiles = all.slice(0, 4).map(tile)
  const expected = onset?.kind === 'measured'
    ? `The model expects the cliff at about lap ${onset.lap}.`
    : onset?.kind === 'estimate' && onset.range
    ? `With no data for this track, the model only has a rough range for the cliff: ${formatOnsetRange(onset.range)}.`
    : ''
  const subtitle = `Laps on that set of tyres, to the last clean lap counted. ${expected} Coloured bars ran past the cliff; grey bars stopped before it.`
  // Known stints first, then those with no cliff reading, which RankedBars lists under their own heading.
  const items: BarItem[] = [
    ...result.stintObservations.map((s) => ({ ...s, cliffed: s.cliffed as boolean | null })),
    ...result.unknownStints.map((s) => ({ ...s, cliffed: null })),
  ]
    .sort((a, b) => b.endLap - a.endLap)
    .map((s, i) => ({
      id: `${s.driver_id ?? 'stint'}-${i}`,
      label: s.driver_id ? names.full(s.driver_id) : 'Driver not listed',
      sublabel: s.cliffed === null ? 'no tyre age recorded' : s.cliffed ? 'ran past the cliff' : 'stopped before it',
      value: s.endLap,
      valueLabel: `lap ${s.endLap}`,
      color: s.cliffed ? color : undefined,
      highlight: s.driver_id ? isFavourite(s.driver_id) : false,
      unranked: s.cliffed === null,
      dim: s.cliffed === null,
    }))

  return (
    <div className="flex flex-col gap-6">
      <Takeaway headline={t.headline} detail={t.detail} thin={t.thin} estimate>
        <p className="mb-3 text-[13px] leading-snug text-muted">
          The <strong className="font-semibold text-[rgb(var(--color-text))]">cliff</strong> is the point where a worn tyre starts losing pace much faster.
        </p>
        {tiles.length > 1 && <StatTiles stats={tiles} />}
      </Takeaway>

      {items.length > 0 && (
        <FanSection title={`How far each ${name} stint ran`} subtitle={subtitle}>
          <RankedBars
            key={`${raceId}-${result.compound}`}
            items={items}
            label={`${name} stints, longest first`}
            showRank={false}
            unrankedTitle="Not known whether these reached the cliff"
          />
        </FanSection>
      )}

      <InfoDisclosure label="About these numbers">
        <p>
          A stint counts as reaching the cliff once it runs past the tyre age at which the tyre model expects the sharp
          drop in pace. It is the model's marker, not a drop measured on the stopwatch. A stint that stopped first may
          have stopped for many reasons, so it does not show the tyre would have lasted. A stint with no recorded tyre age
          is not counted either way. Wet-weather laps and laps flagged as unusual are left out. This covers one race and
          one tyre, so it rests on only a few stints.
        </p>
        {profile?.compound_cliff_severity != null && (
          <p className="mt-2">
            At this track the model expects the cliff to add about {profile.compound_cliff_severity.toFixed(2)}s to a lap
            {severityNote ? ` (${severityNote})` : ''}.
          </p>
        )}
        {profile?.compound_wear_gradient != null && (
          <p className="mt-2">
            Before the cliff, it expects each extra lap on the tyres to cost about {profile.compound_wear_gradient.toFixed(3)}s
            of pace{gradientNote ? ` (${gradientNote})` : ''}.
          </p>
        )}
      </InfoDisclosure>
    </div>
  )
}
