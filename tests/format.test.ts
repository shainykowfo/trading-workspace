import { describe, expect, it } from 'vitest'
import { computeR, fmtR, parseUsd, usd } from '../src/lib/format'
import { nyParts, nyToUtc } from '../src/lib/time'

describe('деньги и R', () => {
  it('parseUsd понимает разные записи', () => {
    expect(parseUsd('550')).toBe(55000)
    expect(parseUsd('-550.5')).toBe(-55050)
    expect(parseUsd('−550')).toBe(-55000)
    expect(parseUsd('$1,234.56')).toBe(123456)
    expect(parseUsd('0')).toBe(0)
    expect(parseUsd('')).toBeNull()
    expect(parseUsd('abc')).toBeNull()
    expect(parseUsd('1.234')).toBeNull()
  })

  it('R = P&L / риск, пустой риск — пустой R', () => {
    expect(computeR(-55000, 55000)).toBe(-1)
    expect(computeR(50000, 25000)).toBe(2)
    expect(computeR(10000, 30000)).toBe(0.33)
    expect(computeR(0, 25000)).toBe(0)
    expect(computeR(30000, null)).toBeNull()
    expect(computeR(30000, 0)).toBeNull()
  })

  it('формат', () => {
    expect(usd(-55000)).toBe('−$550.00')
    expect(usd(50000, true)).toBe('+$500.00')
    expect(usd(0, true)).toBe('$0.00')
    expect(fmtR(-1)).toBe('−1.0 R')
    expect(fmtR(1.5)).toBe('+1.5 R')
    expect(fmtR(null)).toBe('— R')
  })
})

describe('nyToUtc', () => {
  it('зима и лето', () => {
    expect(nyToUtc('2026-11-24', '10:00')).toBe('2026-11-24T15:00:00Z')
    expect(nyToUtc('2026-10-28', '09:35')).toBe('2026-10-28T13:35:00Z')
  })

  it('дни перехода на летнее/зимнее время', () => {
    // 2026-03-08 — переход на летнее, 2026-11-01 — на зимнее
    expect(nyToUtc('2026-03-09', '09:30')).toBe('2026-03-09T13:30:00Z')
    expect(nyToUtc('2026-03-06', '09:30')).toBe('2026-03-06T14:30:00Z')
    expect(nyToUtc('2026-11-02', '09:30')).toBe('2026-11-02T14:30:00Z')
    expect(nyToUtc('2026-10-30', '09:30')).toBe('2026-10-30T13:30:00Z')
  })

  it('туда-обратно', () => {
    for (const [d, t] of [
      ['2026-01-15', '09:30'],
      ['2026-07-04', '10:59'],
      ['2026-12-31', '23:59'],
    ]) {
      const p = nyParts(nyToUtc(d, t))
      expect([p.date, p.time]).toEqual([d, t])
    }
  })
})
