import { useProvenance } from '../../data/provenance'
import { useMemo } from 'react'
import { useSearchParams } from 'react-router-dom'
import FeaturePage from '../../ui/layout/FeaturePage'
import TyreCliffCounts from './TyreCliffCounts'
import SurvivalFanView from './FanView'
import { FAN_CHIPS } from './fanChips'
import { FanEmpty, useIsFan } from '../../ui/fan'
import { methodologyContent, methodologyHref } from './methodology'
import { useQuery } from '../../data/hooks/useQuery'
import { useFilters } from '../../state/FilterContext'
import { useRaceOptions } from '../shared/useRaceOptions'
import { TryChips } from '../shared/tryChips'
import { latestOption, pickChips } from '../shared/tryOptions'
import { transform, toCsvRows, findProfile } from './transform'

import { TechTooltip } from '../../ui/TechTooltip'
import { BORROWED_ESTIMATE_LABEL, CLIFF_ESTIMATE_LABEL, UNKNOWN_SOURCE_LABEL, cliffOnsetDisplay, formatOnsetRange, paramNoteLabel, paramSourceNote } from '../shared/cliffEstimate'
import './queries'
import type { RaceCompoundRow, CompoundProfileRow, StintSummaryRow } from './queries'
import { useDropStaleRace } from '../shared/useDropStaleRace'

function Select({
  label,
  value,
  onChange,
  options,
  disabled,
}: {
  label: string
  value: string
  onChange: (v: string) => void
  options: { value: string; label: string }[]
  disabled?: boolean
}) {
  return (
    <div className="flex flex-col gap-1">
      <label className="text-xs font-medium text-muted uppercase tracking-wider">{label}</label>
      <div className="relative">
        <select
          value={value}
          onChange={e => onChange(e.target.value)}
          disabled={disabled || !options.length}
          className={`bg-surface border border-border rounded py-1.5 px-3 text-sm font-mono
                     text-[rgb(var(--color-text))] focus:outline-none focus:ring-1 focus:ring-accent
                     disabled:opacity-40 cursor-pointer min-w-[160px]`}
        >
          <option value="">-- select --</option>
          {options.map(o => (
            <option key={o.value} value={o.value}>{o.label}</option>
          ))}
        </select>
      </div>
    </div>
  )
}

const FAN_NOTES = (
  <div className="flex flex-col gap-2">
    <p>
      The tyre “cliff” is the point where a worn tyre starts losing pace much faster. A tyre model, fitted on past stints,
      says at what age to expect it. This page shows which stints in one race ran past that age.
    </p>
    <p>
      Teams often stop before the cliff, or for other reasons, so a short stint does not show how long the tyre would have
      lasted. Wet-weather laps and unusual laps are left out. All of this is an estimate.
    </p>
  </div>
)

export default function TyreCliffSurvivalPage() {
  const prov = useProvenance()
  const { season } = useFilters()
  const [searchParams, setSearchParams] = useSearchParams()
  const fan = useIsFan()

  const urlRaceId = searchParams.get('race_id') ?? ''
  const urlCompound = searchParams.get('compound') ?? ''

  const setParam = (key: string, value: string) =>
    setSearchParams(p => { value ? p.set(key, value) : p.delete(key); return p }, { replace: true })

  useDropStaleRace(season, setSearchParams, 'race_id', ['compound'])

  // Load available race x compound combinations for this season
  const { data: raceCompounds, isLoading: rcLoading } = useQuery<RaceCompoundRow[]>(
    'tyre-cliff-survival.race-compounds',
    { season }
  )

  const { raceOptions: allRaceOptions, isLoading: allRacesLoading } = useRaceOptions(season)
  const raceOptions = useMemo(() => {
    if (!raceCompounds) return []
    const available = new Set(raceCompounds.map(r => r.race_id))
    return allRaceOptions.filter(o => available.has(o.value))
  }, [raceCompounds, allRaceOptions])

  // An explicit ?race_id wins; otherwise open on the season's most recent race with stints (not written to the URL).
  const raceId = urlRaceId || latestOption(raceOptions)
  const chips = useMemo(() => pickChips(raceOptions, 3, String(season)), [raceOptions, season])

  const compoundOptions = useMemo(() => {
    if (!raceCompounds || !raceId) return []
    return raceCompounds
      .filter(r => r.race_id === raceId)
      .map(r => ({ value: r.compound, label: r.compound }))
  }, [raceCompounds, raceId])

  // Same rule for the compound: the URL wins, else MEDIUM when the race ran it, else the first listed.
  const compound = urlCompound || (compoundOptions.find(o => o.value === 'MEDIUM') ?? compoundOptions[0])?.value || ''

  // Load compound profile (model fit parameters) for this race x compound
  const { data: profiles } = useQuery<CompoundProfileRow[]>(
    'tyre-cliff-survival.profiles',
    { season }
  )

  // Profiles are keyed by circuit (dim_circuits.circuit_key), not race id: resolve the race's circuit first
  const { data: raceTrack } = useQuery<{ track_id: string }[]>(
    'tyre-cliff-survival.race-track',
    { race_id: raceId },
    { enabled: Boolean(raceId) }
  )
  const trackId = raceTrack?.[0]?.track_id ?? null

  const profile = useMemo(
    () => findProfile(profiles, trackId, compound),
    [profiles, trackId, compound]
  )

  // class_default onset: show the compound's measured-onset IQR (or the label only), not one lap
  const onsetDisplay = profile
    ? cliffOnsetDisplay(profile.compound_cliff_onset_laps, profile.onset_source, profile.onset_iqr_low, profile.onset_iqr_high)
    : null

  // Load per-stint summaries only when both race and compound are selected
  const ready = Boolean(raceId && compound)
  const { data: stints, isLoading: stintsLoading, error } = useQuery<StintSummaryRow[]>(
    'tyre-cliff-survival.stints',
    { race_id: raceId, compound, season },
    { enabled: ready }
  )

  const result = (ready && stints)
    ? transform(profile, stints, compound)
    : null

  const csvFilename = raceId && compound
    ? `tyre-survival-${raceId}-${compound.toLowerCase()}-${season}.csv`
    : `tyre-survival-${season}.csv`

  const tryChips = (
    <TryChips
      chips={chips}
      value={raceId}
      onSelect={v => setSearchParams(p => { p.set('race_id', v); p.delete('compound'); return p }, { replace: true })}
    />
  )

  return (
    <FeaturePage
      title="When Do the Tyres Die?"
      hook="How many stints ran past the tyre age where the model expects the cliff? Counts for one race and one compound."
      badges={[
        {
          label: 'What It Means',
          content: 'If 7 of 10 stints ran past the cliff, 7 stayed out beyond the tyre age where the model expects the sharp loss of pace. It does not measure what happened to their lap times.',
        },
        {
          label: 'Why It Matters',
          content: 'Teams often stop before the cliff, or for other reasons, so a stint that ended first does not show how long the tyre would have lasted.',
        },
        {
          label: "How It's Calculated",
          content: 'Source: fct_cliff_prediction_features (per-lap flag for tyre age past the onset) and dim_compounds_season (model parameters). Stints are counted in the browser. Rain laps and anomaly-flagged laps excluded.',
        },
      ]}
      methodology={methodologyContent}
      methodologyHref={methodologyHref}
      provenance={{
        dataWindow: profile?.data_window ?? prov.dataWindow, dataVersion: prov.dataVersion, labelVersion: prov.labelVersion,
        nObs: result?.stintObservations.length,
        fitDate: profile?.fit_date ?? undefined,
      }}
      csvRows={result ? toCsvRows(result) : undefined}
      csvFilename={csvFilename}
      isLoading={(stintsLoading && ready) || (fan && (rcLoading || allRacesLoading))}
      error={error}
      isEmpty={!fan && ready && result?.actualStintCount === 0}
      fanNotes={FAN_NOTES}
    >
      {fan ? <div className={FAN_CHIPS}>{tryChips}</div> : tryChips}
      <div className="flex flex-wrap gap-4 mb-6">
        <Select
          label="Race"
          value={raceId}
          // One update: back-to-back setSearchParams calls don't chain, so a second one would drop race_id
          onChange={v => setSearchParams(p => {
            v ? p.set('race_id', v) : p.delete('race_id')
            p.delete('compound') // reset compound when race changes
            return p
          }, { replace: true })}
          options={raceOptions}
          disabled={rcLoading}
        />
        <Select
          label="Compound"
          value={compound}
          onChange={v => setParam('compound', v)}
          options={compoundOptions}
          disabled={rcLoading || !raceId}
        />
        {profile && !fan && (
          <div className="flex items-end gap-4 text-xs text-muted">
            <TechTooltip content={onsetDisplay?.kind === 'estimate'
              ? 'No stints to fit at this track: the range is the middle half (25th-75th percentile) of measured onsets for this compound at other tracks and seasons'
              : 'The tyre age at which the tyre model expects the loss of pace to start accelerating'}>
              <span className="cursor-help">Model onset: {onsetDisplay?.kind === 'estimate'
                ? <>{onsetDisplay.range && <span className="font-mono text-[rgb(var(--color-text))]">{formatOnsetRange(onsetDisplay.range)} </span>}<span className="italic">({CLIFF_ESTIMATE_LABEL})</span></>
                : <><span className="font-mono text-[rgb(var(--color-text))]">lap {profile.compound_cliff_onset_laps}</span>{onsetDisplay?.kind === 'measured' && onsetDisplay.borrowed && <span className="italic"> ({BORROWED_ESTIMATE_LABEL})</span>}{onsetDisplay?.kind === 'measured' && onsetDisplay.unknown && <span className="italic"> ({UNKNOWN_SOURCE_LABEL})</span>}</>}</span>
            </TechTooltip>
            <TechTooltip content="The sudden jump in lap time (seconds) when the cliff hits">
              <span className="cursor-help">Severity: <span className="font-mono text-[rgb(var(--color-text))]">+{profile.compound_cliff_severity?.toFixed(2)}s</span>{paramNoteLabel(paramSourceNote(profile.severity_source)) && <span className="italic"> ({paramNoteLabel(paramSourceNote(profile.severity_source))})</span>}</span>
            </TechTooltip>
            <TechTooltip content="The steady pace loss per lap (seconds/lap) before the cliff">
              <span className="cursor-help">Wear rate: <span className="font-mono text-[rgb(var(--color-text))]">{profile.compound_wear_gradient?.toFixed(4)}s/lap</span>{paramNoteLabel(paramSourceNote(profile.gradient_source)) && <span className="italic"> ({paramNoteLabel(paramSourceNote(profile.gradient_source))})</span>}</span>
            </TechTooltip>
          </div>
        )}
      </div>

      {!ready && !fan && (
        <p className="text-sm text-muted py-6">Select a race and compound above to see the stint counts.</p>
      )}
      {!ready && fan && <FanEmpty hint="Try another race or season." />}
      {result && fan && (
        <SurvivalFanView
          result={result}
          profile={profile}
          raceId={raceId}
          season={season}
          compounds={compoundOptions.map(o => o.value)}
        />
      )}
      {result && !fan && <TyreCliffCounts result={result} />}
    </FeaturePage>
  )
}
