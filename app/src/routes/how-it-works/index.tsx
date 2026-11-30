// How it works: the data pipeline into the AI assistant (a six-step strip) and one captured example answer
// with its sources. Static: it reads no data engine, so App.tsx keeps it outside DataLayout like /roadmap.
import { useSiteMode } from '../../state/viewMode'
import HowItWorks from './HowItWorks'
import ExampleAnswerPanel from './ExampleAnswerPanel'

export default function HowItWorksPage() {
  const fan = useSiteMode() === 'fan'
  return (
    <div className={`mx-auto flex max-w-6xl flex-col gap-6 px-4 py-8 sm:px-6 sm:py-10${fan ? ' pb-24 sm:pb-24' : ''}`}>
      <header className="max-w-2xl">
        {fan ? (
          <>
            <span className="font-mono text-[12px] uppercase tracking-widest text-accent">From race data to answers</span>
            <h1 className="mt-2 text-3xl font-bold tracking-tight sm:text-4xl">How it works</h1>
            <p className="mt-3 text-[15px] leading-relaxed text-muted">
              F1 timing data is cleaned up in three stages (Bronze, Silver and Gold) and turned into fact cards. The
              AI assistant reads only those cards, and every number in its answer is checked against them. Below are
              the steps, then one real answer with the cards behind it.
            </p>
          </>
        ) : (
          <>
            <span className="font-mono text-[11px] uppercase tracking-widest text-muted">Pipeline + AI assistant</span>
            <h1 className="mt-2 text-3xl font-bold tracking-tight">How it works</h1>
            <p className="mt-3 text-sm leading-relaxed text-muted">
              Raw F1 timing flows through a Bronze, Silver and Gold pipeline into fact cards. The assistant reads only
              those cards, and every number in its answer is checked against them. Below is the path, then one real
              answer with the cards behind it.
            </p>
          </>
        )}
      </header>
      <HowItWorks />
      <ExampleAnswerPanel />
    </div>
  )
}
