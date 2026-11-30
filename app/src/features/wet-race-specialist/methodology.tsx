import { CANONICAL_DOCS_BASE } from '../../config'

export const methodologyContent = (
  <>
    <p>
      Wet-race skill is measured by comparing a driver's gap to a model teammate in races
      with rain against the same gap in their dry races, across their full 2018–2025 career.
    </p>
    <ul className="list-disc pl-4 mt-3 space-y-1">
      <li><strong>Model teammate</strong>: the real teammate's lap on the same lap number,
        corrected for fuel and adjusted to the driver's tyre compound and age. A race figure is
        the weighted average of those lap-by-lap gaps (positive = the driver is faster).</li>
      <li><strong>Wet advantage</strong>: average gap in races with rain minus average gap in
        dry races. Positive = the driver did better against the model teammate in races with
        rain than in their dry races. Shrunk toward zero by sample size (k=6 prior) so low-n
        drivers appear closer to neutral.</li>
      <li><strong>Wet flag</strong>: <code>race_wet_flag</code> from
        <code> fct_driver_skill_features</code>. Set when rainfall was recorded at any point in
        the driver's race. Rain laps themselves are not measured.</li>
      <li><strong>Eligibility</strong>: at least 4 wet races and 5 dry races with ≥5
        clean laps each. Drivers with fewer observations are excluded.</li>
    </ul>
    <p className="mt-3">
      Both drivers are in the same team's car, so car pace largely cancels. The figure still
      depends on who the teammate was, and on how each car was set up on the day.
    </p>
    <p className="mt-3 text-muted/70">
      Source: <code>fct_driver_skill_features</code>. Career aggregation (2018–2025).
    </p>
  </>
)

export const methodologyHref = `${CANONICAL_DOCS_BASE}/app/wet-race-specialist`
