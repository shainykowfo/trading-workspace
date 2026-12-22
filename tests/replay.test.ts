import { describe, expect, it } from 'vitest'
import { aggregate, bucketStart, isWeekend, lastBar, lastSessionDate, nyFromParts, nyOffset, parseMonth, shiftWeekday, stepEnd, toNy, upperBound, type Series } from '../src/lib/replay/bars'
import { dragHandle, fibPrice, hitTest, lineSegment, logicalToTime, moveBy, newPosition, positionOutcome, positionR, snapToBar, timeToLogical, type Drawing, type Proj } from '../src/lib/replay/drawings'

/** M1-бары подряд от NY-времени start: цена растёт на 1 пункт за бар. */
function series(start: number, n: number): Series {
  const s: Series = { t: new Float64Array(n), o: new Float64Array(n), h: new Float64Array(n), l: new Float64Array(n), c: new Float64Array(n) }
  for (let i = 0; i < n; i++) {
    s.t[i] = start + i * 60
    s.o[i] = 100 + i
    s.h[i] = 100 + i + 0.75
    s.l[i] = 100 + i - 0.5
    s.c[i] = 100 + i + 0.25
  }
  return s
}

describe('время New York', () => {
  it('EDT летом, EST зимой, границы DST', () => {
    expect(nyOffset(Date.UTC(2024, 6, 1) / 1000)).toBe(-4 * 3600)
    expect(nyOffset(Date.UTC(2024, 0, 15) / 1000)).toBe(-5 * 3600)
    // 2024-03-10 07:00 UTC — переход на летнее; 2024-11-03 06:00 UTC — обратно.
    expect(nyOffset(Date.UTC(2024, 2, 10, 6, 59) / 1000)).toBe(-5 * 3600)
    expect(nyOffset(Date.UTC(2024, 2, 10, 7, 0) / 1000)).toBe(-4 * 3600)
    expect(nyOffset(Date.UTC(2024, 10, 3, 5, 59) / 1000)).toBe(-4 * 3600)
    expect(nyOffset(Date.UTC(2024, 10, 3, 6, 0) / 1000)).toBe(-5 * 3600)
    // Первый бар файла: 2010-06-07 00:00 UTC = 2010-06-06 20:00 NY.
    expect(toNy(Date.UTC(2010, 5, 7) / 1000)).toBe(nyFromParts('2010-06-06', '20:00'))
  })
  it('разбор файла месяца: цена × 4, время → NY', () => {
    const a = new Int32Array([Date.UTC(2010, 5, 7) / 1000, 7305, 7306, 7304, 7306, 6])
    const s = parseMonth(a.buffer)
    expect(s.o[0]).toBe(1826.25)
    expect(s.c[0]).toBe(1826.5)
    expect(s.t[0]).toBe(nyFromParts('2010-06-06', '20:00'))
  })
})

describe('таймфреймы из M1', () => {
  const start = nyFromParts('2024-03-15', '09:30')
  const s = series(start, 120)

  it('M5: 5 баров в свече, OHLC верные', () => {
    const bars = aggregate(s, 10, 'M5')
    expect(bars).toHaveLength(2)
    expect(bars[0]).toMatchObject({ start, open: 100, high: 104.75, low: 99.5, close: 104.25 })
  })

  it('незакрытая свеча старшего ТФ — только из показанных M1 (без будущего)', () => {
    const bars = aggregate(s, 33, 'M15') // 09:30–10:02 показано
    const last = bars[bars.length - 1]
    expect(last.start).toBe(start + 30 * 60)
    expect(last.close).toBe(100 + 32 + 0.25)
    expect(last.high).toBe(100 + 32 + 0.75)
    // Ничего из бара №33 и дальше.
    expect(bars.every((b) => b.high <= 100 + 32 + 0.75)).toBe(true)
    expect(lastBar(s, 33, 'M15')).toEqual(last)
  })

  it('H1 по часу, H4 и D — от 18:00 NY', () => {
    expect(bucketStart(nyFromParts('2024-03-15', '09:45'), 'H1')).toBe(nyFromParts('2024-03-15', '09:00'))
    expect(bucketStart(nyFromParts('2024-03-15', '09:45'), 'H4')).toBe(nyFromParts('2024-03-15', '06:00'))
    expect(bucketStart(nyFromParts('2024-03-15', '19:00'), 'H4')).toBe(nyFromParts('2024-03-15', '18:00'))
    expect(bucketStart(nyFromParts('2024-03-15', '09:45'), 'D')).toBe(nyFromParts('2024-03-14', '18:00'))
    expect(bucketStart(nyFromParts('2024-03-15', '18:00'), 'D')).toBe(nyFromParts('2024-03-15', '18:00'))
  })

  it('шаг на 1 бар ТФ закрывает текущую свечу и не дальше', () => {
    expect(stepEnd(s, 0, 'M5')).toBe(5)
    expect(stepEnd(s, 7, 'M5')).toBe(10)
    expect(stepEnd(s, 7, 'M1')).toBe(8)
    expect(stepEnd(s, 120, 'M5')).toBe(120)
  })

  it('старт replay: показаны бары строго до времени старта', () => {
    expect(upperBound(s.t, start + 10 * 60 - 1)).toBe(10)
  })
})

describe('рисунки', () => {
  // Проекция: 1 минута = 10 px от 09:30, 1 пункт = 5 px вниз от 200.
  const t0 = nyFromParts('2024-03-15', '09:30')
  const pr: Proj = { x: (t) => (t - t0) / 6, y: (p) => (200 - p) * 5, width: 800 }
  const base = { id: 'x', sym: 'NQ' }

  it('Long: стоп и тейк по умолчанию — 2R', () => {
    const d = newPosition('long', { t: t0, p: 100 }, 5, 60, base) as Extract<Drawing, { kind: 'long' }>
    expect(d.stop).toBe(95)
    expect(d.target).toBe(110)
    expect(positionR(d)).toBe(2)
    const sh = newPosition('short', { t: t0, p: 100 }, 5, 60, base) as Extract<Drawing, { kind: 'short' }>
    expect(sh.stop).toBe(105)
    expect(sh.target).toBe(90)
  })

  it('попадание: горизонталь, трендовая, прямоугольник, ручка', () => {
    const h: Drawing = { ...base, kind: 'hline', a: { t: t0, p: 150 } }
    expect(hitTest(h, pr, 400, 250 + 3, false)).toBe('body')
    expect(hitTest(h, pr, 400, 270, false)).toBeNull()
    const tr: Drawing = { ...base, kind: 'trend', a: { t: t0, p: 150 }, b: { t: t0 + 600, p: 140 } }
    expect(hitTest(tr, pr, 50, 275, false)).toBe('body')
    expect(hitTest(tr, pr, 50, 200, false)).toBeNull()
    expect(hitTest(tr, pr, 100, 300, true)).toBe('b')
    const r: Drawing = { ...base, kind: 'rect', a: { t: t0, p: 150 }, b: { t: t0 + 600, p: 140 } }
    expect(hitTest(r, pr, 50, 270, false)).toBe('body')
    expect(hitTest(r, pr, 150, 270, false)).toBeNull()
  })

  it('перетаскивание: целиком и за вход позиции (стоп и тейк остаются, как в TradingView)', () => {
    const tr: Drawing = { ...base, kind: 'trend', a: { t: t0, p: 150 }, b: { t: t0 + 600, p: 140 } }
    expect(moveBy(tr, 60, 2)).toMatchObject({ a: { t: t0 + 60, p: 152 }, b: { t: t0 + 660, p: 142 } })
    const pos = newPosition('long', { t: t0, p: 100 }, 5, 60, base)
    const m = dragHandle(pos, 'a', { t: t0 + 120, p: 102 }) as Extract<Drawing, { kind: 'long' }>
    expect(m).toMatchObject({ a: { p: 102 }, stop: 95, target: 110 })
    expect(positionR(m)).toBe(8 / 7)
    expect(moveBy(pos, 0, 3)).toMatchObject({ a: { p: 103 }, stop: 98, target: 113 })
    const s2 = dragHandle(pos, 'stop', { t: t0, p: 97.5 }) as Extract<Drawing, { kind: 'long' }>
    expect(positionR(s2)).toBe(4)
  })

  it('время ↔ логический индекс: рисунок держится на любом ТФ', () => {
    const starts = [0, 300, 600, 900] // M5
    expect(timeToLogical(starts, 300, 450)).toBe(1.5)
    expect(timeToLogical(starts, 300, 1500)).toBe(5)
    expect(timeToLogical(starts, 300, -300)).toBe(-1)
    expect(logicalToTime(starts, 300, 1.5)).toBe(450)
    expect(logicalToTime(starts, 300, 5)).toBe(1500)
    // Разрыв (выходные): время внутри дыры прижимается к концу бара.
    expect(timeToLogical([0, 300, 90000], 300, 5000)).toBe(2)
  })
})

describe('рисовалки как в TradingView', () => {
  const t0 = nyFromParts('2024-03-15', '09:30')
  const pr: Proj = { x: (t) => (t - t0) / 6, y: (p) => (200 - p) * 5, width: 800 }
  const base = { id: 'x', sym: 'NQ' }

  it('луч продлевается вправо до края, продлённая линия — в обе стороны', () => {
    expect(lineSegment('ray', 100, 100, 200, 150, 800)).toEqual([100, 100, 800, 450])
    expect(lineSegment('extended', 100, 100, 200, 150, 800)).toEqual([0, 50, 800, 450])
    expect(lineSegment('trend', 100, 100, 200, 150, 800)).toEqual([100, 100, 200, 150])
    const ray: Drawing = { ...base, kind: 'ray', a: { t: t0, p: 180 }, b: { t: t0 + 600, p: 170 } } // (0,100) → (100,150)
    expect(hitTest(ray, pr, 400, 300, false)).toBe('body') // далеко за второй точкой
    const tr: Drawing = { ...ray, kind: 'trend' }
    expect(hitTest(tr, pr, 400, 300, false)).toBeNull()
  })

  it('вертикальная линия, Fib: уровни 0 — на второй точке, 1 — на первой', () => {
    const v: Drawing = { ...base, kind: 'vline', a: { t: t0 + 600, p: 0 } }
    expect(hitTest(v, pr, 102, 999, false)).toBe('body')
    const f = { a: { t: t0, p: 100 }, b: { t: t0 + 600, p: 200 } }
    expect(fibPrice(f, 0)).toBe(200)
    expect(fibPrice(f, 1)).toBe(100)
    expect(fibPrice(f, 0.5)).toBe(150)
    expect(fibPrice(f, 0.618)).toBeCloseTo(138.2)
    const fib: Drawing = { ...base, kind: 'fib', ...f }
    expect(hitTest(fib, pr, 50, (200 - 150) * 5, false)).toBe('body')
    expect(hitTest(fib, pr, 50, (200 - 160) * 5, false)).toBeNull()
  })

  it('кисть и диапазон: попадание; прямоугольник «вправо» ловится до края', () => {
    const br: Drawing = { ...base, kind: 'brush', a: { t: t0, p: 190 }, pts: [{ t: t0, p: 190 }, { t: t0 + 600, p: 190 }] }
    expect(hitTest(br, pr, 50, 52, false)).toBe('body')
    expect(hitTest(br, pr, 50, 80, false)).toBeNull()
    const r: Drawing = { ...base, kind: 'rect', a: { t: t0, p: 150 }, b: { t: t0 + 600, p: 140 }, style: { color: '#fff', width: 1, dash: 0, extend: true } }
    expect(hitTest(r, pr, 700, 270, false)).toBe('body')
  })

  it('магнит: ближайшая O/H/L/C', () => {
    const bar = { open: 100, high: 105, low: 98, close: 101 }
    expect(snapToBar(104, bar)).toBe(105)
    expect(snapToBar(98.8, bar)).toBe(98)
    expect(snapToBar(100.4, bar)).toBe(100)
    expect(snapToBar(100.6, bar)).toBe(101)
    expect(snapToBar(100.6, undefined)).toBe(100.6)
  })

  it('исход позиции — только по показанным барам; стоп и тейк в одном баре = стоп', () => {
    const s = series(t0, 30) // бар i: high 100.75+i, low 99.5+i
    const long = { kind: 'long' as const, a: { t: t0, p: 100 }, b: { t: t0 + 29 * 60, p: 100 }, stop: 95, target: 110 }
    expect(positionOutcome(s, 5, long)).toBeNull() // до бара 9 тейк не достигнут, а дальше будущее
    expect(positionOutcome(s, 30, long)).toEqual({ hit: 'target', t: t0 + 10 * 60 }) // high 110.75 на баре 10
    const short = { kind: 'short' as const, a: { t: t0, p: 100 }, b: { t: t0 + 29 * 60, p: 100 }, stop: 103, target: 80 }
    expect(positionOutcome(s, 30, short)).toEqual({ hit: 'stop', t: t0 + 3 * 60 })
    const both = { kind: 'long' as const, a: { t: t0, p: 100.25 }, b: { t: t0 + 60, p: 100 }, stop: 99.75, target: 100.5 }
    expect(positionOutcome(s, 30, both)?.hit).toBe('stop')
  })

  it('дни: будни подряд и последняя сессия', () => {
    expect(shiftWeekday('2024-03-15', 1)).toBe('2024-03-18')
    expect(shiftWeekday('2024-03-18', -1)).toBe('2024-03-15')
    expect(isWeekend('2026-09-13')).toBe(true)
    const s = series(nyFromParts('2024-03-14', '09:00'), 60)
    expect(lastSessionDate(s)).toBe('2024-03-14')
  })
})
