// Mini visual for the safety-car card: a strip of race laps with a safety car spell (accent), a virtual safety car
// (outlined) and a flag above each. Decorative and static data, like the other tiles in tileViz. It lives in its own
// file because Fan view is the only place that uses it.
import { motion } from 'framer-motion'

const ACCENT = 'rgb(var(--color-accent))'
const MUTED = 'rgb(var(--color-text-muted))'

const SAFETY_CAR = [5, 6, 7]
const VIRTUAL = [12, 13]

export default function RaceControlViz() {
  return (
    <svg viewBox="0 0 120 64" className="w-full h-full" preserveAspectRatio="xMidYMid meet" role="img" aria-label="Race laps with safety car periods">
      {Array.from({ length: 17 }).map((_, i) => {
        const sc = SAFETY_CAR.includes(i)
        const vsc = VIRTUAL.includes(i)
        return (
          <motion.rect
            key={i} x={9 + i * 6.1} y={30} width={4.6} height={20} rx={1}
            fill={sc ? ACCENT : MUTED} opacity={sc ? 0.9 : vsc ? 0.15 : 0.35}
            stroke={vsc ? ACCENT : 'none'} strokeWidth={vsc ? 1 : 0}
            initial={{ opacity: 0 }} animate={{ opacity: sc ? 0.9 : vsc ? 0.6 : 0.35 }}
            transition={{ delay: 0.035 * i, duration: 0.25 }}
          />
        )
      })}
      {[SAFETY_CAR[0], VIRTUAL[0]].map((lap, i) => (
        <motion.path
          key={lap}
          d={`M ${11.3 + lap * 6.1} 26 V 12 h 12 l -3 4 l 3 4 h -12`}
          fill={i === 0 ? ACCENT : 'none'} stroke={ACCENT} strokeWidth={1.4} strokeLinejoin="round" strokeLinecap="round"
          initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 0.7 + 0.2 * i }}
        />
      ))}
    </svg>
  )
}
