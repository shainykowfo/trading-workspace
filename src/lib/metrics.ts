// Метрики журнала — чистые функции. Договорённости (план v3, раздел 2):
// день/неделя/месяц по времени выхода в NY, неделя с понедельника; win rate с BE и без;
// BE рвёт серию; max drawdown — от нуля по кривой закрытых сделок; пустой R ≠ 0;
// удалённые и архивные не считаются ; пропуски (Missed) сюда не попадают никогда.
import { tr } from './i18n'
import type { Account, Settings, Trade } from '../types'
import { nyParts } from './time'

export type Period = 'day' | 'week' | 'month' | 'all'

/** Сделки, которые входят в метрики: без удалённых и архивных, по времени выхода. */
export function counted(trades: Trade[]): Trade[] {
  return trades.filter((t) => t.kind === 'trade' && !t.deletedAt && !t.archived).sort((a, b) => a.exitAt.localeCompare(b.exitAt))
}

/** День выхода по NY, YYYY-MM-DD. */
export const exitDay = (t: Trade) => nyParts(t.exitAt).date

/** Понедельник недели для даты YYYY-MM-DD. */
export function weekStart(date: string): string {
  const [y, m, d] = date.split('-').map(Number)
  const dt = new Date(Date.UTC(y, m - 1, d))
  const shift = (dt.getUTCDay() + 6) % 7
  dt.setUTCDate(dt.getUTCDate() - shift)
  return dt.toISOString().slice(0, 10)
}

export function periodKey(date: string, period: Period): string {
  if (period === 'day') return date
  if (period === 'week') return weekStart(date)
  if (period === 'month') return date.slice(0, 7)
  return 'all'
}

/** Сделки того же дня/недели/месяца, что и дата ref (YYYY-MM-DD по NY). */
export function inPeriod(trades: Trade[], period: Period, ref: string): Trade[] {
  const key = periodKey(ref, period)
  return trades.filter((t) => periodKey(exitDay(t), period) === key)
}

export interface Summary {
  count: number
  pnlCents: number
  wins: number
  losses: number
  be: number
  /** Доля профитных от всех сделок (BE в знаменателе). null — сделок нет. */
  winRate: number | null
  /** Доля профитных без BE. null — нет ни профитов, ни убытков. */
  winRateExBe: number | null
  /** Средний R по сделкам с R; null — ни у одной нет R. */
  avgR: number | null
  rCount: number
  /** Положительное число центов. */
  maxDrawdownCents: number
  /** Сумма профитов / сумма убытков; null — убытков нет. */
  profitFactor: number | null
  avgWinCents: number | null
  avgLossCents: number | null
  maxWinStreak: number
  maxLossStreak: number
}

export function summarize(input: Trade[]): Summary {
  const trades = counted(input)
  let pnl = 0
  let wins = 0
  let losses = 0
  let be = 0
  let grossWin = 0
  let grossLoss = 0
  let rSum = 0
  let rCount = 0
  let peak = 0
  let dd = 0
  let streak = 0
  let maxW = 0
  let maxL = 0
  for (const t of trades) {
    pnl += t.pnlCents
    peak = Math.max(peak, pnl)
    dd = Math.max(dd, peak - pnl)
    if (t.r !== null) {
      rSum += t.r
      rCount++
    }
    if (t.outcome === 'win') {
      wins++
      grossWin += t.pnlCents
      streak = streak > 0 ? streak + 1 : 1
    } else if (t.outcome === 'loss') {
      losses++
      grossLoss += -t.pnlCents
      streak = streak < 0 ? streak - 1 : -1
    } else {
      be++
      streak = 0
    }
    maxW = Math.max(maxW, streak)
    maxL = Math.max(maxL, -streak)
  }
  const n = trades.length
  return {
    count: n,
    pnlCents: pnl,
    wins,
    losses,
    be,
    winRate: n ? wins / n : null,
    winRateExBe: wins + losses ? wins / (wins + losses) : null,
    avgR: rCount ? rSum / rCount : null,
    rCount,
    maxDrawdownCents: dd,
    profitFactor: grossLoss ? grossWin / grossLoss : null,
    avgWinCents: wins ? Math.round(grossWin / wins) : null,
    avgLossCents: losses ? -Math.round(grossLoss / losses) : null,
    maxWinStreak: maxW,
    maxLossStreak: maxL,
  }
}

/** Число будних дней (Пн–Пт) между датами YYYY-MM-DD включительно. */
export function weekdaysBetween(from: string, to: string): number {
  const [y1, m1, d1] = from.split('-').map(Number)
  const [y2, m2, d2] = to.split('-').map(Number)
  const a = Date.UTC(y1, m1 - 1, d1)
  const b = Date.UTC(y2, m2 - 1, d2)
  if (b < a) return 0
  const days = Math.round((b - a) / 86_400_000) + 1
  const startDow = (new Date(a).getUTCDay() + 6) % 7 // 0 = Пн
  let n = Math.floor(days / 7) * 5
  for (let i = 0; i < days % 7; i++) if ((startDow + i) % 7 < 5) n++
  return n
}

export interface Frequency {
  /** Будних дней от первой до последней сделки включительно. */
  tradingDays: number
  perDay: number | null
  perWeek: number | null
  perMonth: number | null
}

/**
 * Частота сделок: сделок на будний день от первой до последней сделки (по дню выхода NY),
 * неделя = 5 будних дней, месяц = 21 будний день. Праздники не вычитаются.
 */
export function frequency(input: Trade[]): Frequency {
  const trades = counted(input)
  if (!trades.length) return { tradingDays: 0, perDay: null, perWeek: null, perMonth: null }
  const first = exitDay(trades[0])
  const last = exitDay(trades[trades.length - 1])
  // Сделка в выходной даёт 0 будних дней — считаем такой отрезок за 1 день.
  const tradingDays = Math.max(1, weekdaysBetween(first, last))
  const perDay = trades.length / tradingDays
  return { tradingDays, perDay, perWeek: perDay * 5, perMonth: perDay * 21 }
}

/** Кривая P&L по закрытым сделкам: накопленный итог после каждой. */
export function equityCurve(input: Trade[]): { at: string; cumCents: number }[] {
  let cum = 0
  return counted(input).map((t) => ({ at: t.exitAt, cumCents: (cum += t.pnlCents) }))
}

export interface DayStat {
  date: string
  pnlCents: number
  count: number
}

/** Итог по дням (NY, по выходу). */
export function byDay(input: Trade[]): Map<string, DayStat> {
  const days = new Map<string, DayStat>()
  for (const t of counted(input)) {
    const date = exitDay(t)
    const d = days.get(date) ?? { date, pnlCents: 0, count: 0 }
    d.pnlCents += t.pnlCents
    d.count++
    days.set(date, d)
  }
  return days
}

/** Цена нарушений: P&L сделок по правилам против сделок с нарушениями. */
export function ruleCost(input: Trade[]) {
  const ok = { count: 0, pnlCents: 0 }
  const broken = { count: 0, pnlCents: 0 }
  for (const t of counted(input)) {
    const b = t.followedRules ? ok : broken
    b.count++
    b.pnlCents += t.pnlCents
  }
  return { ok, broken }
}

export interface AccountDay {
  /** null — сделки без аккаунта. */
  accountId: string | null
  name: string
  count: number
  pnlCents: number
  /** Сумма R; null — ни у одной сделки нет R. */
  r: number | null
  /** Дневной лимит убытка аккаунта; null — у аккаунта нет. */
  lossLimitCents: number | null
  /** Сколько ещё можно потерять до лимита; null — лимита нет. */
  roomCents: number | null
  overLoss: boolean
}

export interface TodayStat {
  /** Сделки за день по всем аккаунтам — против личного правила «до N в день». */
  count: number
  maxTrades: number
  pnlCents: number
  /** Сумма R за день; null — R нет ни у одной сделки. */
  r: number | null
  overTrades: boolean
  /** Открытые аккаунты — всегда; закрытые и «без аккаунта» — только если сегодня были сделки. */
  accounts: AccountDay[]
}

const sumR = (ts: Trade[]) => (ts.some((t) => t.r !== null) ? Math.round(ts.reduce((s, t) => s + (t.r ?? 0), 0) * 100) / 100 : null)

export function today(input: Trade[], settings: Pick<Settings, 'maxTradesPerDay'>, accounts: Account[], date: string): TodayStat {
  const day = inPeriod(counted(input), 'day', date)
  const pnl = day.reduce((s, t) => s + t.pnlCents, 0)
  const known = new Set(accounts.map((a) => a.id))
  const row = (accountId: string | null, name: string, limit: number | null): AccountDay => {
    const ts = day.filter((t) => (accountId === null ? !t.accountId || !known.has(t.accountId) : t.accountId === accountId))
    const p = ts.reduce((s, t) => s + t.pnlCents, 0)
    return {
      accountId,
      name,
      count: ts.length,
      pnlCents: p,
      r: sumR(ts),
      lossLimitCents: limit,
      roomCents: limit === null ? null : Math.max(0, limit + Math.min(p, 0)),
      overLoss: limit !== null && -p >= limit,
    }
  }
  const rows = accounts.map((a) => row(a.id, a.name, a.dailyLossCents)).filter((r, i) => !accounts[i].closed || r.count > 0)
  const none = row(null, tr('Без аккаунта'), null)
  if (none.count) rows.push(none)
  return {
    count: day.length,
    maxTrades: settings.maxTradesPerDay,
    pnlCents: pnl,
    r: sumR(day),
    overTrades: day.length > settings.maxTradesPerDay,
    accounts: rows,
  }
}

/** Сетка месяца YYYY-MM: недели с понедельника, пустые клетки — null. */
export function monthGrid(month: string): (string | null)[][] {
  const [y, m] = month.split('-').map(Number)
  const first = new Date(Date.UTC(y, m - 1, 1))
  const days = new Date(Date.UTC(y, m, 0)).getUTCDate()
  const lead = (first.getUTCDay() + 6) % 7
  const cells: (string | null)[] = Array(lead).fill(null)
  for (let d = 1; d <= days; d++) cells.push(`${month}-${String(d).padStart(2, '0')}`)
  while (cells.length % 7) cells.push(null)
  const weeks: (string | null)[][] = []
  for (let i = 0; i < cells.length; i += 7) weeks.push(cells.slice(i, i + 7))
  return weeks
}

export function shiftMonth(month: string, delta: number): string {
  const [y, m] = month.split('-').map(Number)
  const d = new Date(Date.UTC(y, m - 1 + delta, 1))
  return d.toISOString().slice(0, 7)
}

// ---------- разрезы R (отчёт «где деньги») ----------

export interface Slice {
  key: string
  count: number
  wins: number
  losses: number
  /** Сумма R по сделкам с R. */
  sumR: number
  rCount: number
  avgR: number | null
  pnlCents: number
  winRate: number | null
}

function slices(input: Trade[], keysOf: (t: Trade) => string[], order?: string[]): Slice[] {
  const m = new Map<string, Slice>()
  for (const t of counted(input)) {
    for (const key of keysOf(t)) {
      const s = m.get(key) ?? { key, count: 0, wins: 0, losses: 0, sumR: 0, rCount: 0, avgR: null, pnlCents: 0, winRate: null }
      s.count++
      if (t.outcome === 'win') s.wins++
      else if (t.outcome === 'loss') s.losses++
      if (t.r !== null) {
        s.sumR += t.r
        s.rCount++
      }
      s.pnlCents += t.pnlCents
      m.set(key, s)
    }
  }
  const out = [...m.values()].map((s) => ({ ...s, avgR: s.rCount ? s.sumR / s.rCount : null, winRate: s.count ? s.wins / s.count : null }))
  if (order) return out.sort((a, b) => order.indexOf(a.key) - order.indexOf(b.key))
  return out.sort((a, b) => b.sumR - a.sumR || b.count - a.count)
}

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']

/** День недели входа по NY. */
export function weekdayOf(t: Trade): string {
  const [y, m, d] = nyParts(t.entryAt).date.split('-').map(Number)
  return WEEKDAYS[(new Date(Date.UTC(y, m - 1, d)).getUTCDay() + 6) % 7]
}

/** Получасовой слот входа по NY: «09:30», «10:00»… */
export function entrySlot(t: Trade): string {
  const [h, m] = nyParts(t.entryAt).time.split(':').map(Number)
  return `${String(h).padStart(2, '0')}:${m < 30 ? '00' : '30'}`
}

export const NO_TAG = 'No tag'

/** R по любому списку тегов сделки (Trigger, Key Level, Target…). */
export function byTag(trades: Trade[], get: (t: Trade) => string[] | undefined): Slice[] {
  return slices(trades, (t) => {
    const v = get(t) ?? []
    return v.length ? v : [NO_TAG]
  })
}

export function bySetup(trades: Trade[]): Slice[] {
  return slices(trades, (t) => (t.setup.length ? t.setup : [NO_TAG]))
}

/** Рынок сделки: микро не отличаются — MNQ = NQ, MES = ES; месяц контракта отбрасывается. */
export function marketOf(t: Pick<Trade, 'symbol'>): string {
  const s = (t.symbol || 'NQ').trim().toUpperCase()
  if (/^M?NQ/.test(s)) return 'NQ'
  if (/^M?ES/.test(s)) return 'ES'
  return s.split(/[s.:]/)[0]
}

export function byMarket(trades: Trade[]): Slice[] {
  return slices(trades, (t) => [marketOf(t)])
}

export function byWeekday(trades: Trade[]): Slice[] {
  return slices(trades, (t) => [weekdayOf(t)], WEEKDAYS)
}

export function byEntrySlot(trades: Trade[]): Slice[] {
  return slices(trades, (t) => [entrySlot(t)]).sort((a, b) => a.key.localeCompare(b.key))
}

export interface MistakeCost extends Slice {
  /** Насколько средний R сделок с этой ошибкой хуже среднего R чистых сделок, умножено на число сделок. */
  costR: number | null
}

/**
 * Цена ошибок в R: по каждому тегу ошибки и нарушения — сколько сделок и сколько R они дали,
 * и во сколько R обошлись против чистых сделок (без ошибок и нарушений).
 * Сделка с двумя ошибками входит в обе строки.
 */
export function mistakeCost(input: Trade[]): { clean: Slice | null; rows: MistakeCost[] } {
  const trades = counted(input)
  const isClean = (t: Trade) => !t.mistakes.length && !t.violations.length && t.followedRules
  const clean = slices(trades.filter(isClean), () => ['Clean'])[0] ?? null
  const base = clean?.avgR ?? null
  const rows = slices(trades, (t) => [...t.mistakes, ...t.violations.map((v) => `Violation: ${v}`)]).map((s) => ({
    ...s,
    costR: base === null || s.avgR === null ? null : (s.avgR - base) * s.rCount,
  }))
  rows.sort((a, b) => (a.costR ?? a.sumR) - (b.costR ?? b.sumR))
  return { clean, rows }
}

/** Чек-лист: сделки, где отмечены все пункты, против неполных. Сделки без чек-листа не считаются. */
export function checklistSplit(input: Trade[], items: string[]): { full: Slice | null; partial: Slice | null } {
  if (!items.length) return { full: null, partial: null }
  const withList = counted(input).filter((t) => Array.isArray(t.checklist))
  const full = (t: Trade) => items.every((i) => t.checklist!.includes(i))
  return {
    full: slices(withList.filter(full), () => [tr('Все пункты')])[0] ?? null,
    partial: slices(withList.filter((t) => !full(t)), () => [tr('Не все')])[0] ?? null,
  }
}
