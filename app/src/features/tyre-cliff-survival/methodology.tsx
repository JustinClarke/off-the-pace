import { CANONICAL_DOCS_BASE } from '../../config'

export const methodologyContent = (
  <>
    <p>
      This page counts the stints of one race and compound by whether they ran past the tyre
      age at which the tyre model expects the cliff. It does not draw a survival curve or
      estimate the chance that a tyre reaches a given lap.
    </p>
    <ul className="list-disc pl-4 mt-3 space-y-1">
      <li>
        <strong>Cliff onset</strong>: a stint's cliff lap is its first counted lap where the
        tyre age is past the onset set in <code>dim_compounds_season</code> for that circuit,
        compound and season (<code>cliff_onset_passed</code> in{' '}
        <code>fct_cliff_prediction_features</code>). It is a model marker, not a drop measured
        from lap times.
      </li>
      <li>
        <strong>Ran past it / ended before it</strong>: a stint that ended first may have
        stopped for any reason, so it does not show how long the tyre would have lasted.
      </li>
      <li>
        <strong>Not known</strong>: a stint with no recorded tyre age is counted on its own,
        never as having ended before the cliff.
      </li>
    </ul>
    <p className="mt-3 text-muted/70">
      Rain laps and anomaly-flagged laps are excluded. The counts cover one race and one
      compound, so they often rest on only a few stints.
    </p>
  </>
)

export const methodologyHref = `${CANONICAL_DOCS_BASE}/app/tyre-cliff-survival`
