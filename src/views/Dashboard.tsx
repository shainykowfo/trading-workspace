import { tr } from '../lib/i18n'
import { useLiveQuery } from 'dexie-react-hooks'
import { useMemo, useState, type ReactNode } from 'react'
import { Segmented } from '../components/ui'
import { JournalHeader } from '../components/journalTabs'
import { db } from '../lib/db'
import { journalOf, useCurrentJournal } from '../lib/workspace'
import { pct, plural, usd } from '../lib/format'
import { bySetup, byTag, byEntrySlot, byWeekday, byMarket, counted, frequency, inPeriod, marketOf, mistakeCost, ruleCost, summarize, exitDay, type Period, type Slice } from '../lib/metrics'
import { settings as CURRENT } from '../lib/settings'
import { dayLabel, nyParts, todayNy } from '../lib/time'
import type { Trade } from '../types'

/*
  Экран «Итоги». Вопрос экрана: «Я в плюсе в R за период и держу ли правила?»
  Самое крупное — итог в R (стратегия считается в R; у импорта из Notion $ нет), стиль «Прибор» (mockups/itogi-3.html, C).
  Своё у продукта — «Вход против окна»: каждая сделка точкой на оси NY-времени поверх окна 09:30–11:00.
  Сетка: 12 колонок, один зазор 24 px (lg). 8 + 4 и 7 + 5 — ряды закрываются на краях холста.
*/

const PERIODS: { value: Period; label: string }[] = [
  { value: 'day', label: 'Day' },
  { value: 'week', label: 'Week' },
  { value: 'month', label: 'Month' },
  { value: 'all', label: 'All' },
]

const PERIOD_EN: Record<Period, string> = { day: 'today', week: 'this week', month: 'this month', all: 'all time' }

/** 0.4 / 1.9 / 12 — частота сделок. */
const freq = (x: number | null) => (x === null ? '—' : x >= 10 ? x.toFixed(0) : x.toFixed(1))

/** +6.73 R / −1.00 R / 0.00 R */
function r2(r: number, d = 2): string {
  const s = Math.abs(r).toFixed(d)
  return `${r < 0 ? '−' : r > 0 ? '+' : ''}${s}`
}

const rTone = (r: number) => (r > 0 ? 'text-gain' : r < 0 ? 'text-loss' : 'text-be')

interface RStats {
  sum: number
  n: number
  avg: number | null
  pf: number | null
  avgWin: number | null
  avgLoss: number | null
  maxDd: number
  curve: { r: number; at: string; tr: number }[]
}

function rStats(trades: Trade[]): RStats {
  let sum = 0
  let peak = 0
  let dd = 0
  let gw = 0
  let gl = 0
  let w = 0
  let l = 0
  const curve: RStats['curve'] = []
  for (const t of trades) {
    if (t.r === null) continue
    sum += t.r
    peak = Math.max(peak, sum)
    dd = Math.max(dd, peak - sum)
    if (t.r > 0) {
      gw += t.r
      w++
    } else if (t.r < 0) {
      gl += -t.r
      l++
    }
    curve.push({ r: sum, at: t.entryAt, tr: t.r })
  }
  const n = curve.length
  return {
    sum,
    n,
    avg: n ? sum / n : null,
    pf: gl ? gw / gl : null,
    avgWin: w ? gw / w : null,
    avgLoss: l ? -gl / l : null,
    maxDd: dd,
    curve,
  }
}

export function Dashboard() {
  const [period, setPeriod] = useState<Period>('all')
  // Отметки (bank holiday, red news…): «Без отметок» — только чистые сделки.
  const [clean, setClean] = useState<'all' | 'clean'>('all')
  // Рынок: NQ / ES (микро считаются как полный контракт). Фильтр — только когда рынков больше одного.
  const [market, setMarket] = useState('all')
  const jid = useCurrentJournal()
  const all = useLiveQuery(() => db.trades.filter((t) => !t.deletedAt && journalOf(t) === jid).toArray(), [jid])
  const date = todayNy()
  const s = CURRENT

  const data = useMemo(() => {
    if (!all) return null
    const flagged = counted(all).some((t) => t.flags?.length)
    const markets = [...new Set(counted(all).map(marketOf))].sort()
    const mk = markets.includes(market) ? market : 'all'
    const trades = counted(all).filter((t) => (clean === 'all' || !t.flags?.length) && (mk === 'all' || marketOf(t) === mk))
    const scoped = period === 'all' ? trades : inPeriod(trades, period, date)
    const days = new Map<string, number>()
    for (const t of scoped) if (t.r !== null) days.set(exitDay(t), (days.get(exitDay(t)) ?? 0) + t.r)
    return {
      flagged,
      markets,
      mk,
      trades,
      scoped,
      sum: summarize(scoped),
      freq: frequency(scoped),
      r: rStats(scoped),
      days: [...days].sort((a, b) => a[0].localeCompare(b[0])).map(([d, r]) => ({ date: d, r })),
      cost: ruleCost(scoped),
      costR: {
        ok: scoped.filter((t) => t.followedRules).reduce((a, t) => a + (t.r ?? 0), 0),
        broken: scoped.filter((t) => !t.followedRules).reduce((a, t) => a + (t.r ?? 0), 0),
      },
    }
  }, [all, period, date, clean, market])

  if (!data) return null
  const { sum, r, cost, costR } = data
  const hasUsd = data.scoped.some((t) => t.pnlCents !== 0)
  const okShare = sum.count ? Math.round((cost.ok.count / sum.count) * 100) : null

  return (
    <div className="space-y-4">
      <div>
        <JournalHeader
          right={
            <div className="flex flex-wrap gap-2">
              {data.markets.length > 1 ? (
                <Segmented
                  label="Instrument"
                  value={data.mk}
                  options={[{ value: 'all', label: 'All' }, ...data.markets.map((m) => ({ value: m, label: m }))]}
                  onChange={setMarket}
                />
              ) : null}
              {data.flagged ? (
                <Segmented
                  label={tr('Отметки')}
                  value={clean}
                  options={[
                    { value: 'all', label: 'All' },
                    { value: 'clean', label: 'Clean' },
                  ]}
                  onChange={setClean}
                />
              ) : null}
              <Segmented label={tr('Период')} value={period} options={PERIODS} onChange={setPeriod} />
            </div>
          }
        />

        <div className="mb-12 grid gap-10 lg:grid-cols-[1.35fr_1fr] lg:gap-14">
          <section className="flex min-w-0 flex-col" aria-labelledby="res-h">
            <h2 id="res-h" className="text-sm font-normal tracking-normal text-faint">
              Net R · {PERIOD_EN[period]} · {sum.count} {sum.count === 1 ? 'trade' : 'trades'}
              {hasUsd ? <span className="num"> · {usd(sum.pnlCents, true)}</span> : null}
            </h2>
            <p className={`num mt-6 text-[clamp(96px,13vw,200px)] leading-[0.85] font-medium tracking-[-0.06em] whitespace-nowrap ${r.sum < 0 ? 'text-loss' : r.n ? 'text-gain' : 'text-faint'}`}>
              {r.n ? r2(r.sum) : '0.00'}
              <small className="ml-3 text-5xl tracking-normal text-faint">R</small>
            </p>
            <div className="mt-8">
              <Curve points={r.curve} />
            </div>
            <dl className="mt-10 flex flex-wrap gap-x-10 gap-y-4" aria-label={tr('Главные показатели')}>
              <Big label="Win rate" value={pct(sum.winRate)} />
              <Big label="Profit factor" value={r.pf === null ? '—' : r.pf.toFixed(2)} />
              <Big label="Max drawdown" value={r.maxDd ? `−${r.maxDd.toFixed(2)} R` : '0.00 R'} bad={r.maxDd > 0} />
              <Big label="Violations" value={String(cost.broken.count)} bad={cost.broken.count > 0} />
            </dl>
          </section>

          <div className="flex flex-col gap-4">
            {jid === 'live' ? <Sample trades={data.trades} /> : null}
            <DaysWidget days={data.days} />
            <LastTrades trades={data.scoped} />
          </div>
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-[1.35fr_1fr]">
        <Widget title="Rule violations cost">
          <div className="grid grid-cols-2 gap-6">
            <CostCell label="Followed rules" count={cost.ok.count} r={costR.ok} />
            <CostCell label="Broke rules" count={cost.broken.count} r={costR.broken} />
          </div>
          {okShare !== null ? <p className="mt-4 text-xs text-faint">Followed rules: <span className="num">{okShare}%</span> of trades</p> : null}
        </Widget>
        <dl className="grid grid-cols-3 gap-px overflow-hidden rounded-2xl border border-line bg-line" aria-label="Trade frequency">
          <Kpi label="Trades / day" value={freq(data.freq.perDay)} sub={data.freq.tradingDays ? `${data.freq.tradingDays} trading ${data.freq.tradingDays === 1 ? 'day' : 'days'}` : '—'} />
          <Kpi label="Trades / week" value={freq(data.freq.perWeek)} sub="5-day week" />
          <Kpi label="Trades / month" value={freq(data.freq.perMonth)} sub="21-day month" />
        </dl>
      </div>

      <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-2xl border border-line bg-line sm:grid-cols-4" aria-label={tr('Показатели')}>
        <Kpi label="Outcomes" value={sum.count ? `${sum.wins} / ${sum.losses} / ${sum.be}` : '—'} sub="W / L / BE" />
        <Kpi label="Avg win" value={r.avgWin === null ? '—' : `${r2(r.avgWin)} R`} sub={r.avgLoss === null ? 'Avg loss —' : `Avg loss ${r2(r.avgLoss)} R`} />
        <Kpi label="Avg R" value={r.avg === null ? '—' : r2(r.avg)} sub={r.n < sum.count ? `R on ${r.n} of ${sum.count} trades` : 'per trade'} />
        <Kpi label="Max streak" value={`${sum.maxWinStreak} / ${sum.maxLossStreak}`} sub="wins / losses in a row" bad={sum.maxLossStreak >= 3} />
      </dl>

      <div className="grid gap-4 lg:grid-cols-12">
        <Widget
          title="Entry vs window"
          className="lg:col-span-7"
          right={
            <span className="flex items-center gap-3 text-xs text-faint">
              <Dot kind="win" /> Win <Dot kind="loss" /> Loss <Dot kind="be" /> BE
            </span>
          }
        >
          <EntryStrip trades={data.scoped} win={s.window} />
        </Widget>

        <Widget title="R by day" className="lg:col-span-5" right={<span className="text-xs text-faint">{data.days.length} {data.days.length === 1 ? 'day' : 'days'}</span>}>
          <DayBars days={data.days.slice(-30)} />
        </Widget>
      </div>

      <div className="grid gap-4 lg:grid-cols-12">
        <Breakdown trades={data.scoped} multiMarket={data.markets.length > 1 && data.mk === 'all'} />
        <MistakesWidget trades={data.scoped} />
      </div>

    </div>
  )
}

function Widget({ title, right, className = '', children }: { title: string; right?: ReactNode; className?: string; children: ReactNode }) {
  return (
    <section className={`card min-w-0 px-6 py-5 ${className}`}>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
        <h2 className="eyebrow">{title}</h2>
        {right}
      </div>
      {children}
    </section>
  )
}

function Kpi({ label, value, sub, bad }: { label: string; value: string; sub: string; bad?: boolean }) {
  return (
    <div className="bg-panel px-4 py-4 md:px-6">
      <dt className="eyebrow">{label}</dt>
      <dd className={`num mt-2.5 text-[22px] leading-none tracking-[-0.02em] ${bad ? 'text-loss' : 'text-fg'}`}>{value}</dd>
      <dd className="mt-1.5 truncate text-xs text-faint">{sub}</dd>
    </div>
  )
}

function Big({ label, value, bad }: { label: string; value: string; bad?: boolean }) {
  return (
    <div>
      <dt className="text-[13px] text-faint">{label}</dt>
      <dd className={`num mt-1.5 text-[28px] leading-tight font-medium tracking-[-0.02em] ${bad ? 'text-loss' : 'text-fg'}`}>{value}</dd>
    </div>
  )
}

function ticks(min: number, max: number, want = 4): number[] {
  const span = Math.max(max - min, 1)
  const raw = span / want
  const mag = 10 ** Math.floor(Math.log10(raw))
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw) ?? 10 * mag
  const lo = Math.floor(min / step) * step
  let hi = Math.ceil(max / step) * step
  if (hi === max && max > 0) hi += step
  const out: number[] = []
  for (let v = lo; v <= hi + 1e-9; v += step) out.push(Math.round(v * 100) / 100)
  return out
}

/** Накопленный R по сделкам: тихая серая линия без осей; точка — последняя сделка, цвет по её результату. */
function Curve({ points }: { points: { r: number; at: string; tr: number }[] }) {
  const [hover, setHover] = useState<number | null>(null)
  if (points.length < 2) return <p className="flex h-[120px] items-center text-sm text-faint">{tr('Кривая появится после двух сделок с R.')}</p>
  const ys = [0, ...points.map((p) => p.r)]
  const lo = Math.min(...ys)
  const hi = Math.max(...ys, lo + 1)
  const W = 640
  const H = 120
  const n = points.length
  const x = (i: number) => (i / n) * W
  const y = (v: number) => (1 - (v - lo) / (hi - lo)) * H
  const d = ys.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join('')
  const p = hover === null ? null : points[hover - 1]
  const at = hover ?? n
  const mark = points[at - 1]
  // Наведение: ближайшая сделка по горизонтали — точка и подпись.
  const onMove = (e: React.MouseEvent<HTMLDivElement>) => {
    const box = e.currentTarget.getBoundingClientRect()
    const i = Math.round(((e.clientX - box.left) / box.width) * n)
    setHover(Math.min(n, Math.max(1, i)))
  }
  return (
    <div className="relative mr-1.5 h-[120px]" onMouseMove={onMove} onMouseLeave={() => setHover(null)}>
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="h-full w-full overflow-visible" role="img" aria-label={tr('Накопленный R по {0} сделкам, итог {1} R', n, r2(points.at(-1)!.r))}>
        <path d={d} fill="none" stroke="var(--color-quiet)" strokeWidth="2" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
      </svg>
      <span
        aria-hidden="true"
        className={`pointer-events-none absolute size-3 -translate-x-1/2 -translate-y-1/2 rounded-full ${mark.tr < 0 ? 'bg-loss' : mark.tr > 0 ? 'bg-gain' : 'bg-be'}`}
        style={{ left: `${(at / n) * 100}%`, top: `${(y(mark.r) / H) * 100}%` }}
      />
      {p && hover !== null ? (
        <div
          className="pointer-events-none absolute top-0 z-10 rounded-[10px] border border-line bg-raised px-3 py-2 text-xs whitespace-nowrap"
          style={hover / n > 0.6 ? { right: `${100 - (hover / n) * 100}%`, marginRight: 10 } : { left: `${(hover / n) * 100}%`, marginLeft: 10 }}
        >
          <p className="text-faint">
            {tr('Сделка ')}<span className="num">{hover}</span> · {dayLabel(nyParts(p.at).date)}
          </p>
          <p className="mt-0.5">
            <span className={`num ${rTone(p.tr)}`}>{r2(p.tr)} R</span>
            <span className="text-faint">{tr(' · итого ')}</span>
            <span className={`num ${rTone(p.r)}`}>{r2(p.r)} R</span>
          </p>
        </div>
      ) : null}
    </div>
  )
}

function Dot({ kind }: { kind: 'win' | 'loss' | 'be' }) {
  const cls = kind === 'win' ? 'bg-gain' : kind === 'loss' ? 'bg-loss' : 'bg-be'
  return <span aria-hidden="true" className={`inline-block size-2 rounded-full ${cls}`} />
}

const toMin = (hm: string) => {
  const [h, m] = hm.split(':').map(Number)
  return h * 60 + m
}
const fromMin = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`

/** Каждая сделка — точка на оси NY-времени; полоса — окно из правил. Совпавшие минуты уходят в следующий ряд. */
function EntryStrip({ trades, win }: { trades: Trade[]; win: { start: string; end: string } }) {
  const ws = toMin(win.start)
  const we = toMin(win.end)
  const pts = trades.map((t) => {
    const time = nyParts(t.entryAt).time
    return { t, time, m: toMin(time), kind: (t.outcome === 'win' ? 'win' : t.outcome === 'loss' ? 'loss' : 'be') as 'win' | 'loss' | 'be' }
  })
  const lo = Math.floor((Math.min(ws - 30, ...pts.map((p) => p.m)) - 1) / 30) * 30
  const hi = Math.ceil((Math.max(we + 30, ...pts.map((p) => p.m)) + 1) / 30) * 30
  const left = (m: number) => ((m - lo) / (hi - lo)) * 100
  const outside = pts.filter((p) => p.m < ws || p.m > we).length
  const lanes: number[][] = []
  const lane = pts.map((p) => {
    let i = lanes.findIndex((l) => l.every((m) => Math.abs(m - p.m) >= 4))
    if (i < 0) i = lanes.push([]) - 1
    lanes[i].push(p.m)
    return i
  })
  const rows = Math.max(lanes.length, 1)
  const labels: number[] = []
  const lstep = hi - lo > 240 ? 60 : 30
  for (let m = lo; m <= hi; m += lstep) labels.push(m)
  return (
    <div>
      <div className="relative" style={{ height: 24 + rows * 18 }}>
        <div className="absolute inset-y-0 bg-raised" style={{ left: `${left(ws)}%`, width: `${left(we) - left(ws)}%` }} aria-hidden="true" />
        <div className="absolute inset-x-0 bottom-0 h-px bg-control" aria-hidden="true" />
        {pts.map((p, i) => (
          <a
            key={p.t.id}
            href={`#/trade/${p.t.id}`}
            title={`${dayLabel(nyParts(p.t.entryAt).date)}, ${p.time} NY`}
            aria-label={tr('Сделка {0}, вход {1}', dayLabel(nyParts(p.t.entryAt).date), p.time)}
            className="absolute grid size-4 -translate-x-1/2 place-items-center hover:scale-125"
            style={{ left: `${left(p.m)}%`, bottom: 6 + lane[i] * 18 }}
          >
            <Dot kind={p.kind} />
          </a>
        ))}
      </div>
      <div className="relative mt-2 h-4" aria-hidden="true">
        {labels.map((m) => (
          <span key={m} className="num absolute -translate-x-1/2 text-[11px] text-faint first:translate-x-0 last:-translate-x-full" style={{ left: `${left(m)}%` }}>
            {fromMin(m)}
          </span>
        ))}
      </div>
      <p className="mt-4 text-sm text-mute">
        {pts.length ? (
          <>
            {tr('Окно ')}{win.start}–{win.end} NY.{' '}
            {outside ? (
              <span className="text-loss">
                {tr('Вне окна: ')}<span className="num">{outside}</span>{tr(' из ')}<span className="num">{pts.length}</span>.
              </span>
            ) : (
              tr('Все входы в окне.')
            )}
          </>
        ) : (
          tr('Окно {0}–{1} NY. Сделок за период нет.', win.start, win.end)
        )}
      </p>
    </div>
  )
}

/** R по дням: столбцы выше и ниже одной нулевой линии, шкала в R. */
function DayBars({ days }: { days: { date: string; r: number }[] }) {
  if (!days.length) return <p className="flex h-40 items-center justify-center rounded-[10px] border border-dashed border-line text-sm text-faint">{tr('Дней с R за период нет.')}</p>
  const tk = ticks(Math.min(0, ...days.map((d) => d.r)), Math.max(0, ...days.map((d) => d.r)), 3)
  const lo = tk[0]
  const hi = tk.at(-1)!
  const pos = (v: number) => ((hi - v) / (hi - lo)) * 100
  return (
    <div className="grid grid-cols-[auto_1fr] gap-x-3">
      <div className="relative h-40 w-10" aria-hidden="true">
        {tk.map((t) => (
          <span key={t} className="num absolute right-0 -translate-y-1/2 text-[11px] text-faint" style={{ top: `${pos(t)}%` }}>
            {r2(t, Number.isInteger(t) ? 0 : 1)}
          </span>
        ))}
      </div>
      <div className="relative h-40" role="img" aria-label={tr('R по дням')}>
        {tk.map((t) => (
          <span key={t} aria-hidden="true" className={`absolute inset-x-0 h-px ${t === 0 ? 'bg-faint' : 'bg-line'}`} style={{ top: `${pos(t)}%` }} />
        ))}
        <div className="absolute inset-0 flex justify-start gap-1">
          {days.map((d) => {
            const up = d.r >= 0
            return (
              <a key={d.date} href={`#/log/${d.date}`} className="group relative max-w-8 flex-1">
                <span className="pointer-events-none absolute bottom-full left-1/2 z-10 mb-1 hidden -translate-x-1/2 rounded-[8px] border border-line bg-raised px-2 py-1 text-xs whitespace-nowrap group-hover:block" style={{ top: 'auto' }}>
                  {dayLabel(d.date)} · <span className={`num ${rTone(d.r)}`}>{r2(d.r)} R</span>
                </span>
                <span
                  className={`absolute inset-x-0 rounded-[2px] transition-opacity group-hover:opacity-70 ${d.r > 0 ? 'bg-gain' : d.r < 0 ? 'bg-loss' : 'bg-be'}`}
                  style={up ? { top: `${pos(d.r)}%`, bottom: `${100 - pos(0)}%` } : { top: `${pos(0)}%`, bottom: `${100 - pos(d.r)}%` }}
                />
              </a>
            )
          })}
        </div>
      </div>
      <span />
      <div className="mt-2 flex justify-between text-[11px] text-faint">
        <span className="num">{days[0].date.slice(5).split('-').reverse().join('.')}</span>
        {days.length > 1 ? <span className="num">{days.at(-1)!.date.slice(5).split('-').reverse().join('.')}</span> : null}
      </div>
    </div>
  )
}

/** Дни периода: сколько в плюсе, лучший и худший день — клик открывает сделки дня. */
function DaysWidget({ days }: { days: { date: string; r: number }[] }) {
  const green = days.filter((d) => d.r > 0).length
  const best = days.length ? days.reduce((a, b) => (b.r > a.r ? b : a)) : null
  const worst = days.length ? days.reduce((a, b) => (b.r < a.r ? b : a)) : null
  const row = (label: string, d: { date: string; r: number } | null) => (
    <a href={d ? `#/log/${d.date}` : undefined} className="flex min-h-10 items-center justify-between gap-3 border-t border-line text-sm hover:text-fg">
      <span className="text-mute">{label}</span>
      {d ? (
        <span>
          <span className="text-faint first-letter:uppercase">{dayLabel(d.date)}</span> <span className={`num ml-2 ${rTone(d.r)}`}>{r2(d.r)} R</span>
        </span>
      ) : (
        <span className="text-faint">—</span>
      )}
    </a>
  )
  return (
    <Widget title="Days" right={days.length ? <span className="num text-[13px] text-faint">{green} of {days.length} green</span> : null}>
      <div className="-mb-1">
        {row('Best day', best)}
        {row('Worst day', worst && worst.r < (best?.r ?? 0) ? worst : null)}
        {days.length ? (
          <p className="flex min-h-10 items-center justify-between gap-3 border-t border-line text-sm">
            <span className="text-mute">Avg day</span>
            <span className={`num ${rTone(days.reduce((a, d) => a + d.r, 0) / days.length)}`}>{r2(days.reduce((a, d) => a + d.r, 0) / days.length)} R</span>
          </p>
        ) : null}
      </div>
    </Widget>
  )
}

function CostCell({ label, count, r }: { label: string; count: number; r: number }) {
  return (
    <div>
      <p className="text-sm text-mute">
        {label} · <span className="num">{count}</span>
      </p>
      <p className={`num mt-2 text-[20px] leading-none ${count ? rTone(r) : 'text-faint'}`}>{count ? `${r2(r)} R` : '—'}</p>
    </div>
  )
}

// ---------- разрезы ----------

type Cut = 'setup' | 'time' | 'weekday' | 'market' | 'trigger' | 'keyLevel' | 'target'
const CUTS: { value: Cut; label: string }[] = [
  { value: 'setup', label: 'Setup' },
  { value: 'time', label: 'Time' },
  { value: 'weekday', label: 'Weekday' },
]
const REASON_CUTS: { value: Cut; label: string }[] = [
  { value: 'trigger', label: 'Trigger' },
  { value: 'keyLevel', label: 'Key Level' },
  { value: 'target', label: 'Target' },
]
const CUT_KEY: Record<Cut, string> = { market: 'Instrument', setup: 'Setup', time: 'Entry NY', weekday: 'Weekday', trigger: 'Trigger', keyLevel: 'Key Level', target: 'Target' }

/** Выборка Setup: модель заморожена до 20 сделок (с 24.11.2026); считаются сделки демо-месяца с 30.11. */
const SAMPLE_FROM = '2026-11-30'
const SAMPLE_SIZE = 20

function Sample({ trades }: { trades: Trade[] }) {
  const s = trades.filter((t) => nyParts(t.entryAt).date >= SAMPLE_FROM && t.r !== null).sort((a, b) => a.entryAt.localeCompare(b.entryAt))
  const n = s.length
  const left = SAMPLE_SIZE - n
  return (
    <Widget title="Setup sample" right={<span className="num text-[13px] text-faint">{n} / {SAMPLE_SIZE}</span>}>
      <div className="grid grid-cols-[repeat(20,1fr)] gap-1" role="progressbar" aria-valuenow={n} aria-valuemax={SAMPLE_SIZE} aria-label={tr('Сделок в выборке')}>
        {Array.from({ length: SAMPLE_SIZE }, (_, i) => {
          const r = s[i]?.r
          return <i key={i} className={`h-7 rounded ${r == null ? 'bg-raised' : r > 0 ? 'bg-gain' : r < 0 ? 'bg-loss' : 'bg-quiet'}`} />
        })}
      </div>
      <p className="mt-3 text-[13px] leading-normal text-mute">
        {left <= 0 ? tr('Выборка набрана — пора вердикт по Setup.') : tr('До вердикта по модели {0} {1}. До этого Setup не меняем.', left, plural(left, tr('сделка'), tr('сделки'), tr('сделок')))}
      </p>
    </Widget>
  )
}

function LastTrades({ trades }: { trades: Trade[] }) {
  const last = [...trades].sort((a, b) => b.entryAt.localeCompare(a.entryAt)).slice(0, 3)
  return (
    <Widget title="Last trades" right={<a href="#/" className="text-[13px] text-faint hover:text-fg">{tr('Весь журнал →')}</a>}>
      {last.length ? (
        <div className="-my-2.5">
          {last.map((t) => {
            const p = nyParts(t.entryAt)
            return (
              <a key={t.id} href={`#/trade/${t.id}`} className="flex justify-between gap-3 border-t border-line py-2.5 text-sm text-mute first:border-t-0 hover:text-fg">
                <span className="num">
                  {p.date.slice(5).split('-').reverse().join('.')} · {p.time} · {t.side === 'long' ? 'Long' : 'Short'}
                </span>
                <span className={`num font-medium ${t.r === null || t.r === 0 ? 'text-fg' : rTone(t.r)}`}>{t.r === null ? '—' : `${r2(t.r)} R`}</span>
              </a>
            )
          })}
        </div>
      ) : (
        <p className="text-sm text-faint">{tr('Сделок за период нет.')}</p>
      )}
    </Widget>
  )
}

/** Где деньги: R по тегу Setup, получасу входа (NY) и дню недели. */
function Breakdown({ trades, multiMarket }: { trades: Trade[]; multiMarket: boolean }) {
  const [cut, setCut] = useState<Cut>('setup')
  // Разрезы по причинам входа — когда они есть у сделок (бэктест).
  const hasReasons = trades.some((t) => t.trigger?.length || t.keyLevel?.length || t.target?.length)
  const cuts = [...(multiMarket ? [{ value: 'market' as Cut, label: 'Instrument' }] : []), ...CUTS, ...(hasReasons ? REASON_CUTS : [])]
  // Разрез исчез (сменили фильтр рынка) — назад к Setup.
  const active: Cut = cuts.some((c) => c.value === cut) ? cut : 'setup'
  const rows = useMemo(
    () =>
      active === 'market'
        ? byMarket(trades)
        : active === 'setup'
        ? bySetup(trades)
        : active === 'time'
          ? byEntrySlot(trades)
          : active === 'weekday'
            ? byWeekday(trades)
            : byTag(trades, (t) => t[active as 'trigger' | 'keyLevel' | 'target']),
    [active, trades],
  )
  return (
    <Widget title="R breakdown" className="lg:col-span-7" right={<div className={`${cuts.length > 4 ? 'w-[560px]' : cuts.length > 3 ? 'w-[360px]' : 'w-[260px]'} max-w-full`}><Segmented label={tr('Разрез')} value={active} options={cuts} onChange={setCut} /></div>}>
      {rows.length ? <SliceTable rows={rows} keyLabel={CUT_KEY[active]} /> : <p className="text-sm text-faint">{tr('Сделок за период нет.')}</p>}
      {active !== 'time' && active !== 'weekday' && active !== 'market' && rows.length ? <p className="mt-3 text-xs text-faint">{tr('Сделка с двумя тегами входит в обе строки.')}</p> : null}
    </Widget>
  )
}

function SliceTable({ rows, keyLabel }: { rows: (Slice & { costR?: number | null })[]; keyLabel: string }) {
  const max = Math.max(...rows.map((r) => Math.abs(r.sumR)), 0.0001)
  const hasCost = rows.some((r) => r.costR !== undefined)
  return (
    <table className="w-full text-sm">
      <thead>
        <tr className="eyebrow text-left">
          <th className="pb-2 font-normal">{keyLabel}</th>
          <th className="pb-2 text-right font-normal">Trades</th>
          <th className="hidden pb-2 text-right font-normal sm:table-cell">Win rate</th>
          <th className="pb-2 text-right font-normal">Avg R</th>
          <th className="pb-2 text-right font-normal">{hasCost ? 'Cost' : 'Σ R'}</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((r) => {
          const v = hasCost ? r.costR ?? null : r.sumR
          return (
            <tr key={r.key} className="border-t border-line">
              <td className="py-2 pr-2">
                <span className="block truncate">{r.key}</span>
                {!hasCost ? (
                  <span className="mt-1 block h-1 rounded-full bg-raised" aria-hidden="true">
                    <span className={`block h-1 rounded-full ${r.sumR >= 0 ? 'bg-gain/70' : 'bg-loss/70'}`} style={{ width: `${(Math.abs(r.sumR) / max) * 100}%` }} />
                  </span>
                ) : null}
              </td>
              <td className="num py-2 text-right align-top">{r.count}</td>
              <td className="num hidden py-2 text-right align-top sm:table-cell">{pct(r.winRate)}</td>
              <td className={`num py-2 text-right align-top ${r.avgR === null ? 'text-faint' : rTone(r.avgR)}`}>{r.avgR === null ? '—' : r2(r.avgR)}</td>
              <td className={`num py-2 text-right align-top ${v === null ? 'text-faint' : rTone(v)}`}>{v === null ? '—' : `${r2(v)} R`}</td>
            </tr>
          )
        })}
      </tbody>
    </table>
  )
}

/** Цена ошибок в R по тегам + чек-лист полный против неполного. */
function MistakesWidget({ trades }: { trades: Trade[] }) {
  const { clean, rows } = useMemo(() => mistakeCost(trades), [trades])
  return (
    <Widget title="Mistakes cost" className="lg:col-span-5">
      <p className="mb-3 text-xs text-faint">
        {tr('Цена — насколько хуже чистых сделок')}{clean?.avgR != null ? <> (Avg R <span className="num">{r2(clean.avgR)} R</span>{tr(', их ')}{clean.count})</> : ''}{tr(', в R за все такие сделки.')}
      </p>
      {rows.length ? <SliceTable rows={rows} keyLabel="Mistake" /> : <p className="text-sm text-faint">{tr('Ошибок с тегами за период нет.')}</p>}
    </Widget>
  )
}
