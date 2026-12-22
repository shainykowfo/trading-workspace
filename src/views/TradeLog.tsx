import { tr } from '../lib/i18n'
import { useLiveQuery } from 'dexie-react-hooks'
import { useMemo } from 'react'
import { Empty } from '../components/ui'
import { CoachTaskButton } from '../components/coach'
import { JournalHeader } from '../components/journalTabs'
import { db } from '../lib/db'
import { journalOf, useCurrentJournal } from '../lib/workspace'
import { dayLabel, nyParts } from '../lib/time'
import { SideMark } from '../components/marks'
import { marketOf } from '../lib/metrics'
import type { Trade } from '../types'

type Filter = 'all' | 'review' | 'win' | 'loss' | 'be' | 'archived'

const FILTERS: { id: Filter; label: string }[] = [
  { id: 'all', label: tr('Все') },
  { id: 'review', label: tr('На разбор') },
  { id: 'win', label: tr('Профит') },
  { id: 'loss', label: tr('Убыток') },
  { id: 'be', label: 'BE' },
  { id: 'archived', label: tr('Архив') },
]

function matches(t: Trade, f: Filter): boolean {
  switch (f) {
    case 'all':
      return !t.archived
    case 'review':
      return t.toReview && !t.archived
    case 'archived':
      return t.archived
    case 'win':
    case 'loss':
    case 'be':
      return t.outcome === f && !t.archived
    default:
      return false
  }
}

interface Day {
  date: string
  r: number
  trades: Trade[]
}

function groupByDay(trades: Trade[]): Day[] {
  const days = new Map<string, Day>()
  for (const t of trades) {
    const date = nyParts(t.entryAt).date
    let day = days.get(date)
    if (!day) days.set(date, (day = { date, r: 0, trades: [] }))
    day.trades.push(t)
    day.r += t.r ?? 0
  }
  return [...days.values()]
}

const plural = (n: number) => {
  const m10 = n % 10
  const m100 = n % 100
  if (m10 === 1 && m100 !== 11) return tr('сделка')
  if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return tr('сделки')
  return tr('сделок')
}

function r2(r: number): string {
  return `${r < 0 ? '−' : r > 0 ? '+' : ''}${Math.abs(r).toFixed(2)}`
}
const rTone = (r: number) => (r > 0 ? 'text-gain' : r < 0 ? 'text-loss' : 'text-be')

/** Колонки строки на компьютере: вход | сторона | setup | отметки | R. */
const COLS = 'grid-cols-[64px_112px_minmax(0,1.6fr)_minmax(0,1fr)_88px]'

export function TradeLog({ filter: raw }: { filter?: string }) {
  // #/log/YYYY-MM-DD — сделки одного дня (переход из календаря).
  const onDay = raw && /^\d{4}-\d{2}-\d{2}$/.test(raw) ? raw : null
  const filter: Filter = FILTERS.some((f) => f.id === raw) ? (raw as Filter) : 'all'
  // Фильтр живёт в адресе: «назад» и перезагрузка его не теряют.
  const setFilter = (f: Filter) => window.location.replace(f === 'all' ? '#/' : `#/log/${f}`)
  const jid = useCurrentJournal()
  const trades = useLiveQuery(() => db.trades.orderBy('entryAt').reverse().filter((t) => !t.deletedAt && journalOf(t) === jid).toArray(), [jid])

  const counts = useMemo(() => {
    const c = Object.fromEntries(FILTERS.map((f) => [f.id, 0])) as Record<Filter, number>
    for (const t of trades ?? []) for (const f of FILTERS) if (matches(t, f.id)) c[f.id]++
    return c
  }, [trades])

  const days = useMemo(() => {
    const list = groupByDay((trades ?? []).filter((t) => (onDay ? true : matches(t, filter))))
    return onDay ? list.filter((d) => d.date === onDay) : list
  }, [trades, filter, onDay])

  if (!trades) return null

  // Как в Итогах: архивные не считаются (metrics.ts), иначе шапка журнала и Итоги расходятся.
  const active = trades.filter((t) => !t.archived)
  const rSum = active.reduce((s, t) => s + (t.r ?? 0), 0)
  const broken = active.filter((t) => !t.followedRules).length

  return (
    <div>
      <JournalHeader />
      {active.length && !onDay ? (
        <div className="mb-10">
          <p className="text-sm text-faint">
            Net R · {active.length} {plural(active.length)}
            {broken ? <>{tr(' · с нарушением ')}<span className="num text-loss">{broken}</span></> : null}
          </p>
          <p className={`mt-5 num text-[clamp(88px,10vw,160px)] leading-[0.85] font-medium tracking-[-0.06em] whitespace-nowrap ${rSum > 0 ? 'text-gain' : rSum < 0 ? 'text-loss' : 'text-faint'}`}>
            {r2(rSum)}
            <small className="ml-3 text-4xl tracking-normal text-faint">R</small>
          </p>
        </div>
      ) : null}
      {onDay ? (
        <p className="flex min-h-11 items-center justify-between gap-3 text-sm">
          <span className="text-mute">
            {tr('Только ')}<span className="text-fg first-letter:lowercase">{dayLabel(onDay)}</span>
          </span>
          <a href="#/" className="text-faint hover:text-fg">
            {tr('Все сделки')}
          </a>
        </p>
      ) : null}
      <div role="tablist" aria-label={tr('Фильтр')} hidden={!!onDay} className="flex w-fit max-w-full gap-0.5 overflow-x-auto rounded-[10px] bg-panel p-[3px] [scrollbar-width:none]">
        {FILTERS.map((f) => {
          const on = filter === f.id
          return (
            <button
              key={f.id}
              role="tab"
              aria-selected={on}
              onClick={() => setFilter(f.id)}
              className={`flex min-h-8 shrink-0 items-center gap-1.5 rounded-[7px] px-3.5 text-[13px] transition-colors ${on ? 'bg-on text-fg' : 'text-faint hover:text-fg'}`}
            >
              {f.label}
              <span className={`num ${f.id === 'review' && counts.review ? 'text-warn' : 'text-faint'}`}>{counts[f.id]}</span>
            </button>
          )
        })}
      </div>

      {filter === 'review' && !onDay ? <CoachTaskButton trades={trades.filter((t) => t.toReview && !t.archived)} /> : null}
      <div className="pt-4">
        {days.length === 0 ? (
          <Empty>
            {trades.length === 0 ? (
              <>
                {tr('Журнал пуст. Первая сделка — кнопка ')}<span className="text-fg">{tr('Новая запись')}</span>.
              </>
            ) : filter === 'archived' ? (
              tr('Архив пуст. Архивные сделки скрыты из ленты и не входят в Итоги и Календарь.')
            ) : (
              tr('В этом фильтре сделок нет.')
            )}
          </Empty>
        ) : (
          <div className="card overflow-hidden">
            <div className={`hidden ${COLS} items-center gap-x-4 border-b border-line px-6 py-3 text-[13px] text-faint lg:grid`}>
              <span>{tr('Вход, NY')}</span>
              <span>{tr('Сторона · рынок')}</span>
              <span>Setup</span>
              <span>{tr('Отметки')}</span>
              <span className="text-right">R</span>
            </div>
            {days.map((day) => (
              <section key={day.date} aria-label={day.date}>
                <h2 className="flex items-baseline justify-between gap-3 border-b border-line px-4 pt-5 pb-2 text-[13px] font-normal md:px-6">
                  <span className="text-faint first-letter:uppercase">{dayLabel(day.date)}</span>
                  {/* Итог дня — только когда сделок больше одной, иначе он повторяет строку. */}
                  {day.trades.length > 1 ? (
                    /* Подытог — серый и мелкий: не спорит с R сделок, читается как подпись дня. */
                    <span className="num text-xs text-faint">
                      {day.trades.length} {day.trades.length < 5 ? tr('сделки') : tr('сделок')} · {r2(day.r)} R
                    </span>
                  ) : null}
                </h2>
                <ul>
                  {day.trades.map((t) => (
                    <TradeRow key={t.id} t={t} />
                  ))}
                </ul>
              </section>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}

function Flags({ t }: { t: Trade }) {
  if (t.followedRules && !t.outsideWindow && !t.toReview) return null
  return (
    <span className="flex flex-wrap gap-x-3 text-[13px]">
      {!t.followedRules ? <span className="text-loss">{tr('Нарушение')}</span> : null}
      {t.outsideWindow ? <span className="text-warn">{tr('Вне окна')}</span> : null}
      {t.toReview ? <span className="text-faint">{tr('На разбор')}</span> : null}
    </span>
  )
}

function Market({ t }: { t: Trade }) {
  return <span className="num text-[12px] text-faint">{marketOf(t)}</span>
}

function SetupTags({ t }: { t: Trade }) {
  // Бэктест без Setup — показываем Trigger и Key Level.
  const tags = t.setup.length ? t.setup : [...(t.trigger ?? []), ...(t.keyLevel ?? [])]
  if (!tags.length) return <span className="text-faint">—</span>
  return (
    <span className="flex min-w-0 flex-wrap gap-1">
      {tags.map((s) => (
        <span key={s} className="rounded-[6px] bg-white/[0.05] px-1.5 py-0.5 text-[12px] whitespace-nowrap text-mute">
          {s}
        </span>
      ))}
    </span>
  )
}

function TradeRow({ t }: { t: Trade }) {
  const e = nyParts(t.entryAt)
  const rCls = t.r === null ? 'text-faint' : rTone(t.r)
  return (
    <li className="log-row border-b border-line last:border-0">
      {/* Телефон: время, сторона | R; ниже setup и отметки. */}
      <a href={`#/trade/${t.id}`} className="grid grid-cols-[1fr_auto] items-center gap-x-4 gap-y-2 px-4 py-3 transition-colors hover:bg-raised md:px-5 lg:hidden">
        <span className="flex min-w-0 items-center gap-3">
          <span className="num text-base text-fg">{e.time}</span>
          <SideMark side={t.side} />
          <Market t={t} />
        </span>
        <span className={`num text-right text-lg leading-none ${rCls}`}>{t.r === null ? '—' : `${r2(t.r)} R`}</span>
        <span className="col-span-2 flex min-w-0 flex-col gap-1.5">
          <SetupTags t={t} />
          <Flags t={t} />
        </span>
      </a>
      {/* Компьютер: строка таблицы. */}
      <a href={`#/trade/${t.id}`} className={`hidden min-h-14 ${COLS} items-center gap-x-4 px-6 py-2.5 transition-colors hover:bg-raised lg:grid`}>
        <span className="num text-fg">{e.time}</span>
        <span className="flex items-center gap-2">
          <SideMark side={t.side} />
          <Market t={t} />
        </span>
        <SetupTags t={t} />
        <span className="min-w-0">
          <Flags t={t} />
        </span>
        <span className={`num text-right text-[15px] ${rCls}`}>{t.r === null ? '—' : `${r2(t.r)} R`}</span>
      </a>
    </li>
  )
}
