import { LOCALE, tr } from '../lib/i18n'
import { JournalHeader } from '../components/journalTabs'
import { useLiveQuery } from 'dexie-react-hooks'
import { useMemo, useState } from 'react'
import { db } from '../lib/db'
import { journalOf, useCurrentJournal } from '../lib/workspace'
import { plural } from '../lib/format'
import { counted, exitDay, monthGrid, shiftMonth } from '../lib/metrics'
import { todayNy } from '../lib/time'

const WEEKDAYS = [tr('Пн'), tr('Вт'), tr('Ср'), tr('Чт'), tr('Пт'), tr('Сб'), tr('Вс')]
const monthFmt = new Intl.DateTimeFormat(LOCALE, { month: 'long' })

function monthTitle(month: string) {
  const [y, m] = month.split('-').map(Number)
  const name = monthFmt.format(new Date(y, m - 1, 1))
  return `${name[0].toUpperCase()}${name.slice(1)} ${y}`
}

const r2 = (r: number) => `${r < 0 ? '−' : r > 0 ? '+' : ''}${Math.abs(r).toFixed(2)}`
const rTone = (r: number) => (r > 0 ? 'text-gain' : r < 0 ? 'text-loss' : 'text-be')
/** Заливка дня, как в TradeZella: плюс — зелёный, минус — красный, ноль/без R — нейтральный. */
const dayTint = (s: DayR | undefined) =>
  !s || !s.hasR ? '' : s.r === 0 ? 'bg-raised' : s.r > 0 ? 'bg-[#242b18]' : 'bg-[#2b1a1c]'

interface DayR {
  r: number
  count: number
  hasR: boolean
}

export function Calendar() {
  const now = todayNy()
  const [month, setMonth] = useState(now.slice(0, 7))
  const jid = useCurrentJournal()
  const all = useLiveQuery(() => db.trades.filter((t) => !t.deletedAt && journalOf(t) === jid).toArray(), [jid])
  const days = useMemo(() => {
    const m = new Map<string, DayR>()
    for (const t of counted(all ?? [])) {
      const d = exitDay(t)
      const s = m.get(d) ?? { r: 0, count: 0, hasR: false }
      s.count++
      if (t.r !== null) {
        s.r += t.r
        s.hasR = true
      }
      m.set(d, s)
    }
    return m
  }, [all])
  const grid = useMemo(() => monthGrid(month), [month])

  if (!all) return null

  let total = 0
  let traded = 0
  let green = 0
  for (const [d, s] of days)
    if (d.startsWith(month)) {
      total += s.r
      traded++
      if (s.r > 0) green++
    }

  return (
    <div className="space-y-4">
      <JournalHeader />
      <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-4 pb-6">
        <div>
          <h2 className="text-sm font-normal tracking-normal text-faint">
            {monthTitle(month)}
            {traded ? <> · <span className="num">{traded}</span> {plural(traded, tr('торговый день'), tr('торговых дня'), tr('торговых дней'))}{tr(', в плюсе ')}<span className="num">{green}</span></> : tr(' · сделок нет')}
          </h2>
          <p className={`mt-5 num text-[clamp(88px,10vw,160px)] leading-[0.85] font-medium tracking-[-0.06em] whitespace-nowrap ${total > 0 ? 'text-gain' : total < 0 ? 'text-loss' : 'text-faint'}`}>
            {r2(total)}
            <small className="ml-3 text-4xl tracking-normal text-faint">R</small>
          </p>
        </div>
        <div className="flex items-center gap-1">
          <button type="button" aria-label={tr('Предыдущий месяц')} onClick={() => setMonth(shiftMonth(month, -1))} className="grid size-11 place-items-center rounded-full text-mute hover:bg-raised hover:text-fg">
            <Chevron dir="left" />
          </button>
          {month !== now.slice(0, 7) ? (
            <button type="button" onClick={() => setMonth(now.slice(0, 7))} className="min-h-11 px-2 text-sm text-mute hover:text-fg">
              {tr('Сегодня')}
            </button>
          ) : null}
          <button type="button" aria-label={tr('Следующий месяц')} onClick={() => setMonth(shiftMonth(month, 1))} className="grid size-11 place-items-center rounded-full text-mute hover:bg-raised hover:text-fg">
            <Chevron dir="right" />
          </button>
        </div>
      </div>

      <div className="grid grid-cols-7 gap-px overflow-hidden rounded-2xl border border-line bg-line md:grid-cols-8" role="grid" aria-label={monthTitle(month)}>
        {WEEKDAYS.map((w) => (
          <div key={w} role="columnheader" className="bg-panel px-1.5 py-2 text-xs text-faint md:px-3">
            {w}
          </div>
        ))}
        <div role="columnheader" className="hidden bg-panel px-3 py-2 text-right text-xs text-faint md:block">
          {tr('Неделя')}
        </div>
        {grid.map((week, wi) => {
          let wR = 0
          let wCount = 0
          for (const d of week) {
            const s = d ? days.get(d) : undefined
            if (s) {
              wR += s.r
              wCount += s.count
            }
          }
          return (
            <div key={wi} role="row" className="contents">
              {week.map((d, i) => {
                const weekend = i >= 5
                const s = d ? days.get(d) : undefined
                const tint = dayTint(s)
                const base = `${tint || (weekend ? 'bg-ink' : 'bg-panel')} min-h-16 md:min-h-24`
                if (!d) return <div key={i} role="gridcell" className={base} />
                const isToday = d === now
                const body = (
                  <>
                    <span className={`num self-start text-xs ${isToday ? 'sel text-fg' : 'text-faint'}`}>{Number(d.slice(8))}</span>
                    {s ? (
                      <span className="block text-right">
                        <span className={`num block text-[12px] leading-tight whitespace-nowrap md:text-[16px] ${s.hasR ? rTone(s.r) : 'text-faint'}`}>{s.hasR ? <>{r2(s.r)}<span className="max-md:hidden"> R</span></> : '—'}</span>
                        <span className="block text-[11px] text-mute">
                          <span className="num">{s.count}</span> <span className="max-md:hidden">{plural(s.count, tr('сделка'), tr('сделки'), tr('сделок'))}</span>
                        </span>
                      </span>
                    ) : null}
                  </>
                )
                const cls = `${base} flex flex-col justify-between px-1.5 py-1.5 md:px-3 md:py-2`
                return s ? (
                  <a key={d} role="gridcell" href={`#/log/${d}`} aria-label={`${d}: ${s.hasR ? r2(s.r) : '—'} R, ${s.count}`} className={`${cls} transition-[filter,background-color] ${tint ? 'hover:brightness-125' : 'hover:bg-raised'}`}>
                    {body}
                  </a>
                ) : (
                  <div key={d} role="gridcell" className={cls}>
                    {body}
                  </div>
                )
              })}
              <div role="gridcell" className={`hidden min-h-24 flex-col items-end justify-end px-3 py-2 md:flex ${wCount ? dayTint({ r: wR, count: wCount, hasR: true }) || 'bg-panel' : 'bg-panel'}`}>
                {wCount ? (
                  <>
                    <span className={`num text-[16px] ${rTone(wR)}`}>{r2(wR)} R</span>
                    <span className="text-[11px] text-faint">
                      <span className="num">{wCount}</span> {plural(wCount, tr('сделка'), tr('сделки'), tr('сделок'))}
                    </span>
                  </>
                ) : (
                  <span className="text-xs text-faint">—</span>
                )}
              </div>
            </div>
          )
        })}
      </div>
      <p className="text-xs text-faint">{tr('День считается по времени выхода в Нью-Йорке. Нажмите на день, чтобы открыть его сделки.')}</p>
    </div>
  )
}

function Chevron({ dir }: { dir: 'left' | 'right' }) {
  return (
    <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
      <path d={dir === 'left' ? 'M10 3 5 8l5 5' : 'M6 3l5 5-5 5'} fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}
