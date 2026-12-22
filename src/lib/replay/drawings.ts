// Рисунки Replay: чистая логика (геометрия, попадание, перетаскивание). Привязка — цена и
// NY-локальное время, поэтому один и тот же рисунок виден на всех ТФ. Набор и поведение —
// как у TradingView (на нём же построен FX Replay).

export interface Pt {
  t: number
  p: number
}

export type Tool =
  | 'trend'
  | 'ray'
  | 'extended'
  | 'arrow'
  | 'hline'
  | 'hray'
  | 'vline'
  | 'rect'
  | 'fib'
  | 'long'
  | 'short'
  | 'range'
  | 'text'
  | 'brush'

export interface Style {
  color: string
  width: number
  /** 0 — сплошная, 1 — пунктир, 2 — точки */
  dash: 0 | 1 | 2
  /** Прямоугольник/зона — продлить вправо (как Extend right в TradingView). */
  extend?: boolean
}

interface Base {
  id: string
  sym: string
  style?: Style
}
export type TwoPoint = 'trend' | 'ray' | 'extended' | 'arrow' | 'rect' | 'fib' | 'range'
export type Drawing =
  | (Base & { kind: TwoPoint; a: Pt; b: Pt })
  | (Base & { kind: 'hline' | 'hray' | 'vline'; a: Pt })
  | (Base & { kind: 'long' | 'short'; a: Pt; b: Pt; stop: number; target: number })
  | (Base & { kind: 'text'; a: Pt; text: string })
  | (Base & { kind: 'brush'; a: Pt; pts: Pt[] })

/** Пересчёт в пиксели (даёт график). */
export interface Proj {
  x(t: number): number | null
  y(p: number): number | null
  width: number
  height?: number
}

export const TWO_POINT: TwoPoint[] = ['trend', 'ray', 'extended', 'arrow', 'rect', 'fib', 'range']
export const isTwoPoint = (t: Tool): t is TwoPoint => (TWO_POINT as string[]).includes(t)

/** Уровни Fib Retracement по умолчанию в TradingView. */
export const FIB_LEVELS: { l: number; color: string }[] = [
  { l: 0, color: '#787b86' },
  { l: 0.236, color: '#ff6b5b' },
  { l: 0.382, color: '#ff9800' },
  { l: 0.5, color: '#4caf50' },
  { l: 0.618, color: '#bff549' },
  { l: 0.786, color: '#00bcd4' },
  { l: 1, color: '#787b86' },
]
/** Цена уровня: 0 — на второй точке, 1 — на первой (как в TradingView). */
export const fibPrice = (d: { a: Pt; b: Pt }, l: number) => d.b.p + (d.a.p - d.b.p) * l

export const PALETTE = ['#2962ff', '#ff6b5b', '#bff549', '#ff9800', '#9c27b0', '#ffeb3b', '#ffffff', '#787b86']

export function defaultStyle(kind: Drawing['kind']): Style {
  switch (kind) {
    case 'rect':
      return { color: '#9c27b0', width: 1, dash: 0 }
    case 'fib':
      return { color: '#787b86', width: 1, dash: 0 }
    case 'range':
      return { color: '#2962ff', width: 1, dash: 0 }
    case 'text':
      return { color: '#ffffff', width: 1, dash: 0 }
    case 'vline':
    case 'hline':
    case 'hray':
      return { color: '#2962ff', width: 1, dash: 0 }
    default:
      return { color: '#2962ff', width: 2, dash: 0 }
  }
}
export const styleOf = (d: Drawing): Style => d.style ?? defaultStyle(d.kind)

/** Позиция long/short: R = прибыль до тейка ÷ риск до стопа. */
export function positionR(d: { a: Pt; stop: number; target: number }): number | null {
  const risk = Math.abs(d.a.p - d.stop)
  if (!risk) return null
  return Math.abs(d.target - d.a.p) / risk
}

/** Новая позиция по клику: стоп — span, тейк — 2R; ширина — 30 баров. */
export function newPosition(kind: 'long' | 'short', a: Pt, span: number, barSec: number, base: Base): Drawing {
  const dir = kind === 'long' ? 1 : -1
  const risk = Math.max(span, 0.25)
  return { ...base, kind, a, b: { t: a.t + 30 * barSec, p: a.p }, stop: a.p - dir * risk, target: a.p + dir * risk * 2 }
}

export type Handle = 'a' | 'b' | 'stop' | 'target' | 'a2' | 'b1'

/** Точки-ручки рисунка (t, p). */
export function handles(d: Drawing): { key: Handle; t: number; p: number }[] {
  switch (d.kind) {
    case 'hline':
    case 'hray':
    case 'vline':
    case 'text':
      return [{ key: 'a', ...d.a }]
    case 'brush':
      return []
    case 'rect':
    case 'range':
      return [
        { key: 'a', ...d.a },
        { key: 'b', ...d.b },
        { key: 'a2', t: d.a.t, p: d.b.p },
        { key: 'b1', t: d.b.t, p: d.a.p },
      ]
    case 'long':
    case 'short':
      return [
        { key: 'a', ...d.a },
        { key: 'b', t: d.b.t, p: d.a.p },
        { key: 'stop', t: d.a.t, p: d.stop },
        { key: 'target', t: d.a.t, p: d.target },
      ]
    default:
      return [
        { key: 'a', ...d.a },
        { key: 'b', ...d.b },
      ]
  }
}

function distToSeg(px: number, py: number, x1: number, y1: number, x2: number, y2: number) {
  const dx = x2 - x1
  const dy = y2 - y1
  const len = dx * dx + dy * dy
  const k = len ? Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / len)) : 0
  return Math.hypot(px - (x1 + k * dx), py - (y1 + k * dy))
}

/**
 * Отрезок линии в пикселях с учётом продления: ray — за вторую точку до края, extended — в обе стороны.
 * Возвращает [x1, y1, x2, y2].
 */
export function lineSegment(kind: Drawing['kind'], ax: number, ay: number, bx: number, by: number, width: number): [number, number, number, number] {
  if (kind !== 'ray' && kind !== 'extended') return [ax, ay, bx, by]
  const dx = bx - ax
  const dy = by - ay
  if (!dx && !dy) return [ax, ay, bx, by]
  // k — параметр точки a + k·(b − a): вперёд до края экрана по x (вертикаль — просто далеко).
  const fwd = dx ? Math.max(1, ((dx > 0 ? width : 0) - ax) / dx) : 1e4 / Math.abs(dy)
  const x2 = ax + dx * fwd
  const y2 = ay + dy * fwd
  if (kind === 'ray') return [ax, ay, x2, y2]
  const back = dx ? Math.min(0, ((dx > 0 ? 0 : width) - ax) / dx) : -1e4 / Math.abs(dy)
  return [ax + dx * back, ay + dy * back, x2, y2]
}

const TOL = 6

/** Попадание мышью: ручка, тело или ничего. */
export function hitTest(d: Drawing, pr: Proj, mx: number, my: number, withHandles: boolean): Handle | 'body' | null {
  if (withHandles)
    for (const h of handles(d)) {
      const x = pr.x(h.t)
      const y = pr.y(h.p)
      if (x != null && y != null && Math.hypot(mx - x, my - y) <= TOL + 2) return h.key
    }
  const ax = pr.x(d.a.t)
  const ay = pr.y(d.a.p)
  switch (d.kind) {
    case 'hline':
      return ay != null && Math.abs(my - ay) <= TOL ? 'body' : null
    case 'vline':
      return ax != null && Math.abs(mx - ax) <= TOL ? 'body' : null
    case 'hray':
      return ax != null && ay != null && mx >= ax - TOL && Math.abs(my - ay) <= TOL ? 'body' : null
    case 'text': {
      if (ax == null || ay == null) return null
      const w = Math.max(20, d.text.length * 7.5)
      return mx >= ax - 2 && mx <= ax + w && my >= ay - 16 && my <= ay + 4 ? 'body' : null
    }
    case 'brush': {
      let px: number | null = null
      let py: number | null = null
      for (const q of d.pts) {
        const x = pr.x(q.t)
        const y = pr.y(q.p)
        if (x == null || y == null) continue
        if (px != null && py != null && distToSeg(mx, my, px, py, x, y) <= TOL) return 'body'
        px = x
        py = y
      }
      return null
    }
    case 'trend':
    case 'ray':
    case 'extended':
    case 'arrow': {
      const bx = pr.x(d.b.t)
      const by = pr.y(d.b.p)
      if (ax == null || ay == null || bx == null || by == null) return null
      const [x1, y1, x2, y2] = lineSegment(d.kind, ax, ay, bx, by, pr.width)
      return distToSeg(mx, my, x1, y1, x2, y2) <= TOL ? 'body' : null
    }
    case 'fib': {
      const bx = pr.x(d.b.t)
      if (ax == null || bx == null) return null
      const [x1, x2] = [Math.min(ax, bx), Math.max(ax, bx)]
      if (mx < x1 - TOL || mx > x2 + TOL) return null
      for (const f of FIB_LEVELS) {
        const y = pr.y(fibPrice(d, f.l))
        if (y != null && Math.abs(my - y) <= TOL) return 'body'
      }
      return null
    }
    case 'rect':
    case 'range':
    case 'long':
    case 'short': {
      const bx = d.kind === 'rect' && styleOf(d).extend ? pr.width : pr.x(d.b.t)
      if (ax == null || bx == null) return null
      const ps = 'stop' in d ? [d.stop, d.target] : [d.a.p, d.b.p]
      const ys = ps.map((p) => pr.y(p))
      if (ys[0] == null || ys[1] == null) return null
      const [x1, x2] = [Math.min(ax, bx), Math.max(ax, bx)]
      const [y1, y2] = [Math.min(ys[0], ys[1]), Math.max(ys[0], ys[1])]
      return mx >= x1 - TOL && mx <= x2 + TOL && my >= y1 - TOL && my <= y2 + TOL ? 'body' : null
    }
  }
}

/** Сдвиг целиком на dt, dp. */
export function moveBy(d: Drawing, dt: number, dp: number): Drawing {
  const sh = (q: Pt): Pt => ({ t: q.t + dt, p: q.p + dp })
  switch (d.kind) {
    case 'hline':
    case 'hray':
    case 'vline':
    case 'text':
      return { ...d, a: sh(d.a) }
    case 'brush':
      return { ...d, a: sh(d.a), pts: d.pts.map(sh) }
    case 'long':
    case 'short':
      return { ...d, a: sh(d.a), b: sh(d.b), stop: d.stop + dp, target: d.target + dp }
    default:
      return { ...d, a: sh(d.a), b: sh(d.b) }
  }
}

/** Перетащить ручку в точку q. */
export function dragHandle(d: Drawing, h: Handle, q: Pt): Drawing {
  switch (d.kind) {
    case 'hline':
    case 'hray':
    case 'vline':
    case 'text':
      return { ...d, a: q }
    case 'brush':
      return d
    case 'rect':
    case 'range':
      if (h === 'a') return { ...d, a: q }
      if (h === 'b') return { ...d, b: q }
      if (h === 'a2') return { ...d, a: { t: q.t, p: d.a.p }, b: { t: d.b.t, p: q.p } }
      return { ...d, a: { t: d.a.t, p: q.p }, b: { t: q.t, p: d.b.p } }
    case 'long':
    case 'short':
      if (h === 'b') return { ...d, b: { t: Math.max(q.t, d.a.t), p: d.b.p } }
      if (h === 'stop') return { ...d, stop: q.p }
      if (h === 'target') return { ...d, target: q.p }
      // Вход (как в TradingView): двигается цена входа и начало; стоп и тейк остаются на своих ценах.
      return { ...d, a: { t: Math.min(q.t, d.b.t), p: q.p }, b: { t: d.b.t, p: q.p } }
    default:
      return h === 'b' ? { ...d, b: q } : { ...d, a: q }
  }
}

/** Магнит: ближайшая из O/H/L/C свечи (как Strong magnet в TradingView). */
export function snapToBar(p: number, bar: { open: number; high: number; low: number; close: number } | null | undefined): number {
  if (!bar) return p
  let best = bar.open
  for (const v of [bar.high, bar.low, bar.close]) if (Math.abs(v - p) < Math.abs(best - p)) best = v
  return best
}

/** Время ↔ логический индекс бара для текущего ТФ: starts — начала свечей, по возрастанию. */
export function timeToLogical(starts: ArrayLike<number>, period: number, t: number): number | null {
  const n = starts.length
  if (!n) return null
  if (t <= starts[0]) return (t - starts[0]) / period
  if (t >= starts[n - 1]) return n - 1 + (t - starts[n - 1]) / period
  let lo = 0
  let hi = n - 1
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1
    if (starts[mid] <= t) lo = mid
    else hi = mid
  }
  return lo + Math.min(1, (t - starts[lo]) / period)
}

export function logicalToTime(starts: ArrayLike<number>, period: number, l: number): number | null {
  const n = starts.length
  if (!n) return null
  if (l <= 0) return starts[0] + l * period
  if (l >= n - 1) return starts[n - 1] + (l - (n - 1)) * period
  const i = Math.floor(l)
  return starts[i] + (l - i) * period
}

export interface Outcome {
  hit: 'target' | 'stop'
  t: number
}

/**
 * Чем закончилась позиция по уже показанным M1-барам (как в TradingView: от времени входа
 * до правого края инструмента). Стоп и тейк в одном баре — считаем стоп (худший случай).
 * Бары за курсором replay не читаются.
 */
export function positionOutcome(
  s: { t: ArrayLike<number>; h: ArrayLike<number>; l: ArrayLike<number> },
  end: number,
  d: { kind: 'long' | 'short'; a: Pt; b: Pt; stop: number; target: number },
): Outcome | null {
  const long = d.kind === 'long'
  let lo = 0
  let hi = end
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (s.t[mid] < d.a.t) lo = mid + 1
    else hi = mid
  }
  for (let i = lo; i < end && s.t[i] <= d.b.t; i++) {
    const stop = long ? s.l[i] <= d.stop : s.h[i] >= d.stop
    const tp = long ? s.h[i] >= d.target : s.l[i] <= d.target
    if (stop) return { hit: 'stop', t: s.t[i] }
    if (tp) return { hit: 'target', t: s.t[i] }
  }
  return null
}
