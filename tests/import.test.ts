import { describe, expect, it } from 'vitest'
import { isDuplicate, parseCsv, parseMoney, parseTimestamp, readTrades, rootSymbol, toTradeInput } from '../src/lib/importCsv'
import { byEntrySlot, bySetup, byWeekday, checklistSplit, mistakeCost } from '../src/lib/metrics'
import type { Trade } from '../src/types'

// Шапка Tradovate «Performance» (Account Reports → Performance → CSV).
const TRADOVATE = `symbol,_priceFormat,_priceFormatType,_tickSize,buyFillId,sellFillId,qty,buyPrice,sellPrice,pnl,boughtTimestamp,soldTimestamp,duration
MNQZ6,-2,0,0.25,1,2,1,21000.25,21010.25,$20.00,12/01/2026 15:35:10,12/01/2026 15:41:02,5min 52sec
MNQZ6,-2,0,0.25,3,4,1,21020.00,21030.00,$(20.00),12/01/2026 16:10:05,12/01/2026 16:02:00,8min
MNQZ6,-2,0,0.25,5,6,1,21020.00,21030.00,$(20.00),12/01/2026 16:10:05,12/01/2026 16:02:30,8min
NQZ6,-2,0,0.25,7,8,1,21000,21000,$0.00,bad,12/01/2026 16:30:00,0
`

describe('импорт CSV', () => {
  it('парсит кавычки и точку с запятой', () => {
    expect(parseCsv('a;b\n"x;1";"y""z"\n')).toEqual([['a', 'b'], ['x;1', 'y"z']])
  })
  it('деньги', () => {
    expect(parseMoney('$1,234.50')).toBe(123450)
    expect(parseMoney('$(25.00)')).toBe(-2500)
    expect(parseMoney('-25')).toBe(-2500)
    expect(parseMoney('1.234,50')).toBe(123450)
    expect(parseMoney('abc')).toBeNull()
  })
  it('время: Берлин зимой UTC+1, NY зимой UTC−5, AM/PM', () => {
    expect(parseTimestamp('12/01/2026 15:35:10', 'Europe/Berlin')).toBe('2026-12-01T14:35:10Z')
    expect(parseTimestamp('2026-12-01 09:35', 'America/New_York')).toBe('2026-12-01T14:35:00Z')
    expect(parseTimestamp('12/01/2026 9:35:00 AM', 'America/New_York')).toBe('2026-12-01T14:35:00Z')
    expect(parseTimestamp('01.12.2026 15:35:10', 'Europe/Berlin')).toBe('2026-12-01T14:35:10Z')
    // Лето: Берлин UTC+2.
    expect(parseTimestamp('07/01/2026 15:30:00', 'Europe/Berlin')).toBe('2026-07-01T13:30:00Z')
  })
  it('корень контракта', () => {
    expect(rootSymbol('MNQZ6')).toBe('MNQ')
    expect(rootSymbol('NQZ2026')).toBe('NQ')
    expect(rootSymbol('MNQ 12-26')).toBe('MNQ')
    expect(rootSymbol('ES')).toBe('ES')
  })
  it('Tradovate: сторона по времени, склейка частей, ошибки строк', () => {
    const r = readTrades(TRADOVATE, 'Europe/Berlin')
    expect(r.missing).toEqual([])
    expect(r.errors).toEqual([{ line: 5, reason: 'время не прочиталось' }])
    expect(r.trades).toHaveLength(3)
    const [a, b] = r.trades
    expect(a).toMatchObject({ symbol: 'MNQ', side: 'long', qty: 1, entryAt: '2026-12-01T14:35:10Z', exitAt: '2026-12-01T14:41:02Z', pnlCents: 2000 })
    // Short: продал 16:02 и 16:02:30, откупил 16:10:05 — части с одним входом (продажа) не склеиваются, это две сделки.
    expect(b.side).toBe('short')
  })
  it('шорты с одним входом склеиваются', () => {
    const csv = `symbol,qty,pnl,boughtTimestamp,soldTimestamp
MNQZ6,1,$10.00,12/01/2026 16:10:05,12/01/2026 16:02:00
MNQZ6,1,$12.00,12/01/2026 16:11:00,12/01/2026 16:02:00`
    const r = readTrades(csv, 'Europe/Berlin')
    expect(r.trades).toHaveLength(1)
    expect(r.trades[0]).toMatchObject({ side: 'short', qty: 2, pnlCents: 2200, entryAt: '2026-12-01T15:02:00Z', exitAt: '2026-12-01T15:11:00Z' })
  })
  it('нет нужных колонок', () => {
    expect(readTrades('a,b\n1,2', 'UTC').missing).toContain('pnl')
  })
  it('Entry/Exit + Side', () => {
    const r = readTrades('Instrument,Side,Entry Time,Exit Time,P&L\nNQ,Sell,2026-12-01 09:40,2026-12-01 09:55,-250', 'America/New_York')
    expect(r.trades[0]).toMatchObject({ symbol: 'NQ', side: 'short', pnlCents: -25000 })
  })
  it('в сделку: комиссия, R, исход, окно, повтор', () => {
    const p = { symbol: 'MNQ', side: 'long' as const, qty: 2, entryAt: '2026-12-01T14:35:10Z', exitAt: '2026-12-01T14:41:02Z', pnlCents: 2000 }
    const t = toTradeInput(p, { tz: 'UTC', feeCentsPerContract: 100, riskCents: 2000, window: { start: '09:30', end: '11:00' }, accountId: null })
    expect(t.pnlCents).toBe(1800)
    expect(t.r).toBe(0.9)
    expect(t.outcome).toBe('win')
    expect(t.outsideWindow).toBe(false)
    expect(isDuplicate(p, [{ symbol: 'MNQZ6', side: 'long', entryAt: '2026-12-01T14:35:00Z', deletedAt: null }])).toBe(true)
    expect(isDuplicate(p, [{ symbol: 'MNQ', side: 'short', entryAt: '2026-12-01T14:35:00Z', deletedAt: null }])).toBe(false)
  })
})

let n = 0
function tr(entryAt: string, r: number, extra: Partial<Trade> = {}): Trade {
  n++
  return {
    id: `x${n}`, schema: 1, kind: 'trade', createdAt: entryAt, updatedAt: entryAt, rev: 1, deviceId: 'd', deletedAt: null,
    symbol: 'NQ', side: 'long', entryAt, exitAt: entryAt, outcome: r > 0 ? 'win' : r < 0 ? 'loss' : 'be', pnlCents: r * 25000,
    riskCents: 25000, r, rManual: false, grade: null, emotion: null, acceptedLoss: null, followedRules: true, violations: [],
    outsideWindow: false, setup: [], mistakes: [], notes: '', reflection: {}, shots: [], toReview: false, archived: false, ...extra,
  }
}

describe('разрезы R', () => {
  // 01.12.2026 — вторник; 14:35Z = 09:35 NY.
  const ts = [
    tr('2026-12-01T14:35:00Z', 2, { setup: ['iFVG 1m'], checklist: ['a', 'b'] }),
    tr('2026-12-01T15:05:00Z', -1, { setup: ['iFVG 1m', 'HTF FVG'], mistakes: ['Ранний вход'], checklist: ['a'] }),
    tr('2026-12-02T15:40:00Z', -1, { mistakes: ['Ранний вход'], followedRules: false, violations: ['Вне окна'] }),
    tr('2026-12-03T14:50:00Z', 1),
  ]
  it('по Setup, сортировка по Σ R, без тега отдельно', () => {
    const s = bySetup(ts)
    expect(s.map((x) => [x.key, x.count, x.sumR])).toEqual([
      ['iFVG 1m', 2, 1],
      ['No tag', 2, 0],
      ['HTF FVG', 1, -1],
    ])
  })
  it('по получасу входа NY и дню недели', () => {
    expect(byEntrySlot(ts).map((x) => [x.key, x.count])).toEqual([['09:30', 2], ['10:00', 1], ['10:30', 1]])
    expect(byWeekday(ts).map((x) => [x.key, x.sumR])).toEqual([['Tue', 1], ['Wed', -1], ['Thu', 1]])
  })
  it('цена ошибок против чистых сделок', () => {
    const { clean, rows } = mistakeCost(ts)
    expect(clean).toMatchObject({ count: 2, avgR: 1.5 })
    const early = rows.find((r) => r.key === 'Ранний вход')!
    expect(early.count).toBe(2)
    expect(early.costR).toBe(-5) // (−1 − 1.5) × 2
    expect(rows.find((r) => r.key === 'Violation: Вне окна')!.costR).toBe(-2.5)
  })
  it('чек-лист: полный против неполного, сделки без поля не считаются', () => {
    const c = checklistSplit(ts, ['a', 'b'])
    expect(c.full).toMatchObject({ count: 1, sumR: 2 })
    expect(c.partial).toMatchObject({ count: 1, sumR: -1 })
  })
})
