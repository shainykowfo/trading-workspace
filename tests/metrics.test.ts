// 20 тестовых сделок, все ожидаемые цифры посчитаны руками (см. комментарии).
import { describe, expect, it } from 'vitest'
import { byDay, byMarket, counted, frequency, marketOf, weekdaysBetween, equityCurve, inPeriod, monthGrid, periodKey, ruleCost, shiftMonth, summarize, today, weekStart } from '../src/lib/metrics'
import type { Outcome, Trade } from '../src/types'

let seq = 0
function t(day: string, usd: number, outcome: Outcome, r: number | null, ok = true, extra: Partial<Trade> = {}): Trade {
  seq++
  // Ноябрь 2026 после 1.11 — EST (UTC−5): 10:00 NY = 15:00Z.
  const exitAt = extra.exitAt ?? `2026-11-${day}T15:${String(seq).padStart(2, '0')}:00Z`
  return {
    id: `t${seq}`,
    schema: 1,
    kind: 'trade',
    createdAt: exitAt,
    updatedAt: exitAt,
    rev: 1,
    deviceId: 'dev-test',
    deletedAt: null,
    symbol: 'NQ',
    side: 'long',
    entryAt: exitAt,
    exitAt,
    outcome,
    pnlCents: usd * 100,
    riskCents: r === null ? null : 25_000,
    r,
    rManual: false,
    grade: 'A',
    emotion: null,
    acceptedLoss: null,
    followedRules: ok,
    violations: ok ? [] : ['Вне окна'],
    outsideWindow: false,
    setup: [],
    mistakes: [],
    notes: '',
    reflection: {},
    shots: [],
    toReview: false,
    archived: false,
    ...extra,
  }
}

//  #  день   P&L   исход  R   правила   кривая
const TRADES: Trade[] = [
  t('02', 500, 'win', 2), //            500
  t('02', -250, 'loss', -1), //         250
  t('03', -250, 'loss', -1, false), //    0
  t('04', 250, 'win', 1), //            250
  t('05', 0, 'be', 0), //               250
  // Выход 6.11 в 20:00 NY = 7.11 01:00Z — должен попасть в 6.11 (пятница).
  t('06', 750, 'win', 3, true, { exitAt: '2026-11-07T01:00:00Z' }), // 1000 пик
  t('09', -250, 'loss', -1), //          750
  t('09', -250, 'loss', -1, false), //   500
  t('10', -250, 'loss', -1, false), //   250  ← просадка 750 от пика 1000
  t('11', 500, 'win', 2), //             750
  t('12', 500, 'win', 2), //            1250
  t('13', 0, 'be', 0), //               1250
  t('16', 250, 'win', null), //         1500  (риск не указан → R пустой)
  t('17', -500, 'loss', -2, false), //  1000
  t('18', 500, 'win', 2), //            1500
  t('19', 500, 'win', 2, true), // 2000
  t('20', -250, 'loss', -1), //         1750
  t('23', 1000, 'win', 4), //           2750
  t('24', -250, 'loss', -1), //         2500
  t('25', 0, 'be', 0, false), //        2500
  // Удалённая — не считается.
  t('26', 10_000, 'win', 40, true, { deletedAt: '2026-11-26T16:00:00Z' }),
]

describe('summarize — 20 сделок', () => {
  const s = summarize(TRADES)
  it('количество и P&L', () => {
    expect(s.count).toBe(20)
    expect([s.wins, s.losses, s.be]).toEqual([9, 8, 3])
    expect(s.pnlCents).toBe(250_000) // 4750 − 2250
  })
  it('win rate с BE и без', () => {
    expect(s.winRate).toBeCloseTo(9 / 20)
    expect(s.winRateExBe).toBeCloseTo(9 / 17)
  })
  it('avg R без пустых R', () => {
    expect(s.rCount).toBe(19)
    expect(s.avgR).toBeCloseTo(9 / 19)
  })
  it('max drawdown от нуля по кривой', () => {
    expect(s.maxDrawdownCents).toBe(75_000)
  })
  it('profit factor, средние', () => {
    expect(s.profitFactor).toBeCloseTo(4750 / 2250)
    expect(s.avgWinCents).toBe(Math.round(475_000 / 9))
    expect(s.avgLossCents).toBe(-Math.round(225_000 / 8))
  })
  it('серии: BE рвёт серию', () => {
    expect(s.maxWinStreak).toBe(2)
    expect(s.maxLossStreak).toBe(3)
  })
  it('пусто — без деления на ноль', () => {
    const e = summarize([])
    expect(e.count).toBe(0)
    expect(e.winRate).toBeNull()
    expect(e.avgR).toBeNull()
    expect(e.profitFactor).toBeNull()
    expect(e.maxDrawdownCents).toBe(0)
  })
  it('просадка с первой же сделки считается от нуля', () => {
    expect(summarize([t('02', -300, 'loss', -1.2)]).maxDrawdownCents).toBe(30_000)
  })
})

describe('периоды', () => {
  it('неделя с понедельника', () => {
    expect(weekStart('2026-11-01')).toBe('2026-10-26') // воскресенье
    expect(weekStart('2026-11-02')).toBe('2026-11-02')
    expect(weekStart('2026-11-08')).toBe('2026-11-02')
    expect(periodKey('2026-11-30', 'month')).toBe('2026-11')
  })
  it('день по времени выхода в NY', () => {
    expect(summarize(inPeriod(TRADES, 'day', '2026-11-06')).pnlCents).toBe(75_000)
    expect(inPeriod(TRADES, 'day', '2026-11-07')).toHaveLength(0)
  })
  it('итоги недель сходятся с месяцем', () => {
    const weeks = ['2026-11-02', '2026-11-09', '2026-11-16', '2026-11-23'].map((d) => summarize(inPeriod(TRADES, 'week', d)).pnlCents)
    expect(weeks).toEqual([100_000, 25_000, 50_000, 75_000])
    expect(summarize(inPeriod(TRADES, 'month', '2026-11-15')).pnlCents).toBe(250_000)
  })
})

describe('прочее', () => {
  it('кривая P&L', () => {
    const c = equityCurve(TRADES)
    expect(c).toHaveLength(20)
    expect(c.at(-1)?.cumCents).toBe(250_000)
    expect(Math.max(...c.map((p) => p.cumCents))).toBe(275_000)
  })
  it('по дням', () => {
    const d = byDay(TRADES)
    expect(d.get('2026-11-09')).toEqual({ date: '2026-11-09', pnlCents: -50_000, count: 2 })
    expect(d.has('2026-11-26')).toBe(false)
  })
  it('цена нарушений', () => {
    const c = ruleCost(TRADES)
    expect(c.broken).toEqual({ count: 5, pnlCents: -125_000 })
    expect(c.ok).toEqual({ count: 15, pnlCents: 375_000 })
  })
  it('сегодня: лимит убытка — по аккаунтам', () => {
    // 9.11: −$250 на A (лимит $500) и −$250 без аккаунта; B без лимита; C закрыт и без сделок — скрыт.
    const day = [
      t('09', -250, 'loss', -1, true, { accountId: 'A' }),
      t('09', -250, 'loss', -1),
      t('10', -500, 'loss', -2, true, { accountId: 'A' }),
    ]
    const accounts = [
      { id: 'A', name: 'Lucid 25K', dailyLossCents: 50_000, maxLossCents: 100_000, closed: false },
      { id: 'B', name: 'Демо', dailyLossCents: null, maxLossCents: null, closed: false },
      { id: 'C', name: 'Tradeify', dailyLossCents: 60_000, maxLossCents: null, closed: true },
    ]
    const s = today(day, { maxTradesPerDay: 2 }, accounts, '2026-11-09')
    expect([s.count, s.pnlCents, s.overTrades]).toEqual([2, -50_000, false])
    expect(s.accounts.map((a) => [a.name, a.count, a.pnlCents, a.roomCents, a.overLoss])).toEqual([
      ['Lucid 25K', 1, -25_000, 25_000, false],
      ['Демо', 0, 0, null, false],
      ['Без аккаунта', 1, -25_000, null, false],
    ])
    const next = today(day, { maxTradesPerDay: 2 }, accounts, '2026-11-10').accounts[0]
    expect([next.roomCents, next.overLoss]).toEqual([0, true])
  })
  it('сетка месяца', () => {
    const g = monthGrid('2026-11')
    expect(g).toHaveLength(6)
    expect(g[0]).toEqual([null, null, null, null, null, null, '2026-11-01'])
    expect(g[5][0]).toBe('2026-11-30')
    expect(shiftMonth('2026-01', -1)).toBe('2025-12')
  })
})

describe('архив', () => {
  it('архивные сделки не входят в метрики', () => {
    const arch = t('28', 500, 'win', 2, true, { archived: true })
    expect(counted([...TRADES, arch])).toHaveLength(counted(TRADES).length)
  })
})

describe('частота и рынок', () => {
  it('будние дни между датами', () => {
    expect(weekdaysBetween('2026-11-02', '2026-11-06')).toBe(5) // Пн–Пт
    expect(weekdaysBetween('2026-11-02', '2026-11-15')).toBe(10) // две недели
    expect(weekdaysBetween('2026-11-07', '2026-11-08')).toBe(0) // Сб–Вс
    expect(weekdaysBetween('2026-11-06', '2026-11-09')).toBe(2) // Пт–Пн
    expect(weekdaysBetween('2026-11-09', '2026-11-06')).toBe(0)
  })
  it('сделок в день / неделю / месяц', () => {
    // 4 сделки со 2.11 (Пн) по 13.11 (Пт) — 10 будних дней.
    const f = frequency([t('02', 100, 'win', 1), t('04', -100, 'loss', -1), t('10', 100, 'win', 1), t('13', 0, 'be', 0)])
    expect(f.tradingDays).toBe(10)
    expect(f.perDay).toBeCloseTo(0.4)
    expect(f.perWeek).toBeCloseTo(2)
    expect(f.perMonth).toBeCloseTo(8.4)
  })
  it('пусто и выходной', () => {
    expect(frequency([]).perDay).toBeNull()
    expect(frequency([t('07', 100, 'win', 1)]).tradingDays).toBe(1) // суббота
  })
  it('рынок: микро = полный контракт', () => {
    expect(['NQ', 'MNQ', 'mnqz6', 'ES', 'MES', 'ESH2027', ''].map((symbol) => marketOf({ symbol }))).toEqual(['NQ', 'NQ', 'NQ', 'ES', 'ES', 'ES', 'NQ'])
    const rows = byMarket([t('02', 100, 'win', 2), t('03', -100, 'loss', -1, true, { symbol: 'ES' }), t('04', 100, 'win', 1, true, { symbol: 'MES' })])
    expect(rows.map((r) => [r.key, r.count, r.sumR])).toEqual([['NQ', 1, 2], ['ES', 2, 0]])
  })
})
