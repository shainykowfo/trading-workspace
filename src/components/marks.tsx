import { tr } from '../lib/i18n'
import { settings } from '../lib/settings'
import type { Grade, Side } from '../types'

// Направление: Long — лайм, Short — красный.
export function SideMark({ side }: { side: Side }) {
  const long = side === 'long'
  return (
    <span className={`flex w-16 shrink-0 items-center gap-1 text-[13px] ${long ? 'text-gain' : 'text-loss'}`}>
      <svg viewBox="0 0 12 12" width="12" height="12" aria-hidden="true" className="shrink-0">
        <path
          d={long ? 'M6 10V2M2.5 5.5 6 2l3.5 3.5' : 'M6 2v8M2.5 6.5 6 10l3.5-3.5'}
          fill="none"
          stroke="currentColor"
          strokeWidth="1.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
      {long ? 'Long' : 'Short'}
    </span>
  )
}

export function GradeMark({ grade }: { grade: Grade }) {
  return (
    <span
      title={tr('Оценка {0}', grade)}
      className={`num grid size-5 place-items-center rounded-[4px] border text-[11px] leading-none font-semibold ${
        grade === 'A' ? 'border-mute text-fg' : 'border-control text-mute'
      }`}
    >
      {grade}
    </span>
  )
}

const toMin = (hhmm: string) => {
  const [h, m] = hhmm.split(':').map(Number)
  return h * 60 + m
}
const hm = (min: number) => `${Math.floor(min / 60)}:${String(min % 60).padStart(2, '0')}`

/** Шкала полоски: окно из настроек ± 15 минут (по умолчанию 9:15–11:15). */
export function sessionScale() {
  const ws = toMin(settings.window.start)
  const we = Math.max(toMin(settings.window.end), ws + 30)
  return { t0: ws - 15, span: we - ws + 30, ws, we, from: hm(ws - 15), to: hm(we + 15) }
}

/** Где в сессии NY Open прошла сделка: светлая зона — окно 9:30–11:00, отрезок — вход → выход. */
export function SessionBar({ entry, exit, tone, large }: { entry: string; exit: string; tone: 'gain' | 'loss' | 'flat'; large?: boolean }) {
  const { t0, span, ws, we } = sessionScale()
  const pct = (min: number) => `${(Math.min(Math.max(min - t0, 0), span) / span) * 100}%`
  const a = toMin(entry)
  const b = Math.max(toMin(exit), a + 1)
  const color = tone === 'gain' ? 'bg-fg' : tone === 'loss' ? 'bg-loss' : 'bg-faint'
  return (
    <div className={`relative w-full ${large ? 'h-4' : 'h-3'}`} aria-hidden="true">
      <div className="absolute inset-x-0 top-1/2 h-px -translate-y-1/2 bg-line" />
      <div className="absolute inset-y-0 bg-raised" style={{ left: pct(ws), right: `calc(100% - ${pct(we)})` }} />
      <div
        className={`absolute top-1/2 -translate-y-1/2 rounded-full ${color} ${large ? 'h-1.5' : 'h-1'}`}
        style={{ left: pct(a), width: `max(4px, calc(${pct(b)} - ${pct(a)}))` }}
      />
    </div>
  )
}
