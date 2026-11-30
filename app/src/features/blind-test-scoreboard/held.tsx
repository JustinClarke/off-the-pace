// Launch hold: the Blind Test results do not match the Stint Simulator, so the page shows no predictions, scores or
// accuracy claim. The scoreboard stays in page.tsx; export it from index.ts again to bring it back.
import { Link } from 'react-router-dom'

export default function BlindTestHeld() {
  return (
    <div className="mx-auto max-w-2xl px-4 py-10">
      <h1 className="text-2xl font-bold tracking-tight text-[rgb(var(--color-text))]">Blind Test is on hold</h1>
      <p className="mt-4 text-sm leading-relaxed text-muted">
        No predictions or scores are published here.
      </p>
      <p className="mt-4 text-sm">
        <Link to="/ml" className="text-accent underline">Back to Predictions</Link>
      </p>
    </div>
  )
}
