// Бары для Replay: время — «NY-локальные секунды» (America/New_York, записанное как UTC),
// чтобы шкала графика показывала время Нью-Йорка без библиотек часовых поясов.

export type TF = 'M1' | 'M3' | 'M5' | 'M15' | 'H1' | 'H4' | 'D'
export const TFS: TF[] = ['M1', 'M3', 'M5', 'M15', 'H1', 'H4', 'D']
export const TF_SEC: Record<TF, number> = { M1: 60, M3: 180, M5: 300, M15: 900, H1: 3600, H4: 14400, D: 86400 }

/** M1-бары: столбцы. t — NY-локальные секунды открытия бара, по возрастанию. */
export interface Series {
  t: Float64Array
  o: Float64Array
  h: Float64Array
  l: Float64Array
  c: Float64Array
}

export interface Bar {
  /** Начало корзины ТФ (NY-локальные секунды) — по нему считаем позицию рисунков. */
  start: number
  /** Время для графика (у D — полночь торговой даты). */
  time: number
  open: number
  high: number
  low: number
  close: number
}

// ---- Часовой пояс America/New_York (правило США с 2007 г.) ----

const dstCache = new Map<number, [number, number]>()

/** Начало и конец летнего времени в UTC-секундах для года. */
function dstBounds(year: number): [number, number] {
  let b = dstCache.get(year)
  if (b) return b
  const nthSunday = (month: number, n: number) => {
    const first = new Date(Date.UTC(year, month, 1)).getUTCDay()
    return 1 + ((7 - first) % 7) + (n - 1) * 7
  }
  // 2:00 по местному: в марте это 7:00 UTC (EST −5), в ноябре — 6:00 UTC (EDT −4).
  const start = Date.UTC(year, 2, nthSunday(2, 2), 7) / 1000
  const end = Date.UTC(year, 10, nthSunday(10, 1), 6) / 1000
  b = [start, end]
  dstCache.set(year, b)
  return b
}

export function nyOffset(utc: number): number {
  const year = new Date(utc * 1000).getUTCFullYear()
  const [s, e] = dstBounds(year)
  return utc >= s && utc < e ? -4 * 3600 : -5 * 3600
}

export const toNy = (utc: number) => utc + nyOffset(utc)

/** «2024-03-15», «09:30» (время NY) → NY-локальные секунды. */
export function nyFromParts(date: string, time: string): number {
  const [y, m, d] = date.split('-').map(Number)
  const [hh, mm] = time.split(':').map(Number)
  return Date.UTC(y, m - 1, d, hh || 0, mm || 0) / 1000
}

export function nyParts(ny: number): { date: string; time: string } {
  const iso = new Date(ny * 1000).toISOString()
  return { date: iso.slice(0, 10), time: iso.slice(11, 16) }
}

// ---- Разбор файла месяца ----

/** Записи по 6 × int32: t (UTC с), o, h, l, c (× 4), volume. */
export function parseMonth(buf: ArrayBuffer): Series {
  const a = new Int32Array(buf)
  const n = Math.floor(a.length / 6)
  const s: Series = { t: new Float64Array(n), o: new Float64Array(n), h: new Float64Array(n), l: new Float64Array(n), c: new Float64Array(n) }
  for (let i = 0, j = 0; i < n; i++, j += 6) {
    s.t[i] = toNy(a[j])
    s.o[i] = a[j + 1] / 4
    s.h[i] = a[j + 2] / 4
    s.l[i] = a[j + 3] / 4
    s.c[i] = a[j + 4] / 4
  }
  return s
}

export function concatSeries(parts: Series[]): Series {
  const n = parts.reduce((s, p) => s + p.t.length, 0)
  const out: Series = { t: new Float64Array(n), o: new Float64Array(n), h: new Float64Array(n), l: new Float64Array(n), c: new Float64Array(n) }
  let k = 0
  for (const p of parts) {
    for (const key of ['t', 'o', 'h', 'l', 'c'] as const) out[key].set(p[key], k)
    k += p.t.length
  }
  return out
}

/** Первый индекс с t[i] > x. */
export function upperBound(t: ArrayLike<number>, x: number): number {
  let lo = 0
  let hi = t.length
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (t[mid] <= x) lo = mid + 1
    else hi = mid
  }
  return lo
}

// ---- Таймфреймы ----

const SESSION_BASE = 18 * 3600 // торговый день CME начинается в 18:00 NY

export function bucketStart(ny: number, tf: TF): number {
  const p = TF_SEC[tf]
  if (tf === 'H4' || tf === 'D') return Math.floor((ny - SESSION_BASE) / p) * p + SESSION_BASE
  return Math.floor(ny / p) * p
}

/** Время свечи на графике: у D — полночь торговой даты (бар 18:00 вт → «ср»). */
export function barTime(start: number, tf: TF): number {
  return tf === 'D' ? start + 6 * 3600 : start
}

/**
 * Свечи ТФ из M1-баров [from, end). end — сколько баров уже показано: всё, что дальше, не читается,
 * поэтому последняя свеча старшего ТФ — частичная, из уже показанных M1.
 */
export function aggregate(s: Series, end: number, tf: TF, from = 0): Bar[] {
  const out: Bar[] = []
  let cur: Bar | null = null
  for (let i = from; i < end; i++) {
    const b = bucketStart(s.t[i], tf)
    if (!cur || cur.start !== b) {
      cur = { start: b, time: barTime(b, tf), open: s.o[i], high: s.h[i], low: s.l[i], close: s.c[i] }
      out.push(cur)
    } else {
      if (s.h[i] > cur.high) cur.high = s.h[i]
      if (s.l[i] < cur.low) cur.low = s.l[i]
      cur.close = s.c[i]
    }
  }
  return out
}

/** Последняя (возможно незакрытая) свеча ТФ по показанным барам [0, end). */
export function lastBar(s: Series, end: number, tf: TF): Bar | null {
  if (end <= 0) return null
  const b = bucketStart(s.t[end - 1], tf)
  let i = end - 1
  while (i > 0 && bucketStart(s.t[i - 1], tf) === b) i--
  return aggregate(s, end, tf, i)[0] ?? null
}

/** Сколько M1-баров показать, чтобы закрыть следующую свечу ТФ (шаг «на 1 бар» текущего ТФ). */
export function stepEnd(s: Series, end: number, tf: TF): number {
  if (end >= s.t.length) return end
  const b = bucketStart(s.t[end], tf)
  let i = end
  while (i < s.t.length && bucketStart(s.t[i], tf) === b) i++
  return i
}

/** Дата последней сессии с баром 09:30 NY (по умолчанию для старта — не выходной и не обрыв файла). */
export function lastSessionDate(s: Series, hhmm = '09:30'): string | null {
  const [hh, mm] = hhmm.split(':').map(Number)
  const tod = hh * 3600 + mm * 60
  for (let i = s.t.length - 1; i >= 0; i--) if (((s.t[i] % 86400) + 86400) % 86400 === tod) return nyParts(s.t[i]).date
  return null
}

/** Следующий / предыдущий будний день (сб и вс пропускаем). */
export function shiftWeekday(date: string, dir: 1 | -1): string {
  const d = new Date(`${date}T12:00:00Z`)
  do d.setUTCDate(d.getUTCDate() + dir)
  while (d.getUTCDay() === 0 || d.getUTCDay() === 6)
  return d.toISOString().slice(0, 10)
}

export const isWeekend = (date: string) => {
  const w = new Date(`${date}T12:00:00Z`).getUTCDay()
  return w === 0 || w === 6
}
