import { useState, useEffect } from 'react'
import FeaturePage from '../../ui/layout/FeaturePage'
import ModelMetricsChart from './ModelMetricsChart'
import { methodologyContent, methodologyHref } from './methodology'
import { transform, toCsvRows } from './transform'
import type { ModelMetricsResult } from './transform'
import { MODELS_BASE } from '../../ml/manifest'
import { useIsFan } from '../../ui/fan'
import ModelMetricsFanView from './FanView'

const MODEL_CARD_URL = `${MODELS_BASE}/model_card.json`

export default function ModelMetricsPage() {
  const [result, setResult] = useState<ModelMetricsResult | null>(null)
  const [isLoading, setIsLoading] = useState(true)
  const [error, setError] = useState<Error | null>(null)
  const fan = useIsFan()

  useEffect(() => {
    let cancelled = false
    setIsLoading(true)
    fetch(MODEL_CARD_URL)
      .then(r => {
        if (!r.ok) throw new Error(`Failed to load model card: ${r.status}`)
        return r.json()
      })
      .then(raw => {
        if (!cancelled) {
          setResult(transform(raw))
          setIsLoading(false)
        }
      })
      .catch(err => {
        if (!cancelled) {
          setError(err instanceof Error ? err : new Error(String(err)))
          setIsLoading(false)
        }
      })
    return () => { cancelled = true }
  }, [])

  return (
    <FeaturePage
      title="ML Model Metrics"
      hook="Every number here is read from model_card.json a machine-generated audit trail. Five XGBoost models trained on 110k laps of real F1 data, each reported against two things a strong per-cohort baseline, and the ceiling of what is actually reachable."
      badges={[
        {
          label: 'What It Means',
          content: "The degradation trio (p10/p50/p90) predicts how much pace a tyre will lose next lap. The cliff classifier catches the window before a tyre falls off a cliff. Stint life estimates how many laps remain.",
        },
        {
          label: 'Why It Matters',
          content: "Every fitted number traces to a tracked artefact, beats a strong baseline, and carries an interval on that margin laps inside one stint are not independent draws, so a point estimate alone overstates certainty. No 2026 races are scored here; this page shows the 2025 CV fold, scored by models trained on 2018–2024.",
        },
        {
          label: "How It's Calculated",
          content: "Season-grouped TimeSeriesSplit (5 folds, expanding window). Final fold = 2025 data. Baselines are per-cohort group-means / majority-class priors. Intervals: paired t across the five folds, plus a bootstrap resampling whole stints. Ceilings: the improvement a predictor with perfect stint-level knowledge could reach. Calibration: conformal coverage targeting 80% at nominal.",
        },
      ]}
      methodology={methodologyContent}
      methodologyHref={methodologyHref}
      provenance={result ? {
        fitDate: result.generated_at.slice(0, 10),
        dataWindow: result.training_seasons.join(', '),
        nObs: result.n_training_rows,
        modelVersion: result.version.replace(/^v/, ''),
        datasetFingerprint: result.dataset_fingerprint,
      } : undefined}
      csvRows={result ? toCsvRows(result) : undefined}
      csvFilename="ml-model-metrics.csv"
      isLoading={isLoading}
      error={error}
      isEmpty={result?.models.length === 0}
      fanNotes={
        <div className="flex flex-col gap-2">
          <p>
            Five prediction models: three estimate how much time a tyre will cost over the next five laps (a low end, a
            middle guess and a high end), one calls when the tyre will suddenly lose pace, and one estimates how many laps
            are left in the stint.
          </p>
          <p>
            Each is checked against a simple guess, such as the typical past figure for the same tyre, track and tyre
            age, and the margin is checked across several seasons. The figures are read straight from the file written
            when the models were trained. No 2026 races are scored here; the scores come
            from an earlier test season.
          </p>
        </div>
      }
    >
      {result && fan && <ModelMetricsFanView result={result} />}
      {result && !fan && <ModelMetricsChart result={result} />}
    </FeaturePage>
  )
}
