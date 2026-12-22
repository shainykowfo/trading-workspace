// Слой рисунков поверх свечей: один series primitive Lightweight Charts рисует всё сразу.
import { tr } from '../i18n'
import type { IPrimitivePaneRenderer, IPrimitivePaneView, ISeriesPrimitive, SeriesAttachedParameter, Time } from 'lightweight-charts'
import { FIB_LEVELS, fibPrice, handles, lineSegment, positionR, styleOf, type Drawing, type Outcome, type Proj } from './drawings'

type CanvasRenderingTarget2D = Parameters<IPrimitivePaneRenderer['draw']>[0]

export interface LayerProj extends Proj {
  /** Логический индекс бара для времени (для подписи «N баров»). */
  lg(t: number): number | null
}

const SEL = '#ffffff'
const FONT = '"Manrope Variable", system-ui, sans-serif'

export function alpha(hex: string, a: number): string {
  const h = hex.replace('#', '')
  const n = parseInt(h.length === 3 ? h.replace(/./g, (c) => c + c) : h, 16)
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`
}

export class DrawingLayer implements ISeriesPrimitive<Time> {
  drawings: Drawing[] = []
  preview: Drawing | null = null
  selected: string | null = null
  hovered: string | null = null
  hidden = false
  proj: LayerProj | null = null
  /** Исход позиции long/short по показанным барам. */
  outcome: ((d: Extract<Drawing, { kind: 'long' | 'short' }>) => Outcome | null) | null = null
  /** x-координаты начала торговых дней (18:00 NY) в видимой области. */
  breaks: (() => number[]) | null = null
  private request: (() => void) | null = null
  private views: IPrimitivePaneView[]

  constructor() {
    const top: IPrimitivePaneRenderer = { draw: (t) => this.draw(t) }
    const bottom: IPrimitivePaneRenderer = { draw: (t) => this.drawBreaks(t) }
    this.views = [
      { renderer: () => bottom, zOrder: () => 'bottom' },
      { renderer: () => top, zOrder: () => 'top' },
    ]
  }

  attached(p: SeriesAttachedParameter<Time>) {
    this.request = p.requestUpdate
  }
  detached() {
    this.request = null
  }
  updateAllViews() {}
  paneViews() {
    return this.views
  }
  update() {
    this.request?.()
  }

  private drawBreaks(target: CanvasRenderingTarget2D) {
    const xs = this.breaks?.()
    if (!xs?.length) return
    target.useMediaCoordinateSpace(({ context: ctx, mediaSize }) => {
      ctx.save()
      ctx.strokeStyle = 'rgba(255,255,255,0.16)'
      ctx.setLineDash([4, 4])
      ctx.lineWidth = 1
      for (const x of xs) {
        const px = Math.round(x) + 0.5
        ctx.beginPath()
        ctx.moveTo(px, 0)
        ctx.lineTo(px, mediaSize.height)
        ctx.stroke()
      }
      ctx.restore()
    })
  }

  private draw(target: CanvasRenderingTarget2D) {
    const pr = this.proj
    if (!pr) return
    target.useMediaCoordinateSpace(({ context: ctx, mediaSize }) => {
      const list = this.hidden ? [] : this.drawings
      const all = this.preview ? [...list, this.preview] : list
      for (const d of all)
        drawOne(ctx, d, pr, mediaSize.width, mediaSize.height, d.id === this.selected || d === this.preview, d.id === this.hovered, this.outcome)
    })
  }
}

function dashOf(dash: number): number[] {
  return dash === 1 ? [6, 4] : dash === 2 ? [1.5, 3] : []
}

function drawOne(
  ctx: CanvasRenderingContext2D,
  d: Drawing,
  pr: LayerProj,
  width: number,
  height: number,
  sel: boolean,
  hover: boolean,
  outcomeOf: DrawingLayer['outcome'],
) {
  const st = styleOf(d)
  const ax = pr.x(d.a.t)
  const ay = pr.y(d.a.p)
  ctx.save()
  ctx.lineWidth = st.width + (hover && !sel ? 0.5 : 0)
  ctx.strokeStyle = st.color
  ctx.setLineDash(dashOf(st.dash))
  ctx.font = `12px ${FONT}`
  switch (d.kind) {
    case 'hline':
      if (ay == null) break
      line(ctx, 0, ay, width, ay)
      ctx.setLineDash([])
      priceTag(ctx, width, ay, d.a.p, st.color)
      break
    case 'hray':
      if (ay == null || ax == null) break
      line(ctx, ax, ay, width, ay)
      break
    case 'vline':
      if (ax == null) break
      line(ctx, ax, 0, ax, height)
      break
    case 'trend':
    case 'ray':
    case 'extended':
    case 'arrow': {
      const bx = pr.x(d.b.t)
      const by = pr.y(d.b.p)
      if (ax == null || ay == null || bx == null || by == null) break
      const [x1, y1, x2, y2] = lineSegment(d.kind, ax, ay, bx, by, width)
      line(ctx, x1, y1, x2, y2)
      if (d.kind === 'arrow') {
        const ang = Math.atan2(by - ay, bx - ax)
        const len = 8 + st.width * 2
        ctx.setLineDash([])
        ctx.beginPath()
        ctx.moveTo(bx - len * Math.cos(ang - 0.45), by - len * Math.sin(ang - 0.45))
        ctx.lineTo(bx, by)
        ctx.lineTo(bx - len * Math.cos(ang + 0.45), by - len * Math.sin(ang + 0.45))
        ctx.stroke()
      }
      break
    }
    case 'rect': {
      const bx = st.extend ? width : pr.x(d.b.t)
      const by = pr.y(d.b.p)
      if (ax == null || ay == null || bx == null || by == null) break
      const x = Math.min(ax, bx)
      const y = Math.min(ay, by)
      ctx.fillStyle = alpha(st.color, 0.2)
      ctx.fillRect(x, y, Math.abs(bx - ax), Math.abs(by - ay))
      ctx.strokeRect(x, y, Math.abs(bx - ax), Math.abs(by - ay))
      break
    }
    case 'fib': {
      const bx = pr.x(d.b.t)
      const by = pr.y(d.b.p)
      if (ax == null || ay == null || bx == null || by == null) break
      const x1 = Math.min(ax, bx)
      const x2 = Math.max(ax, bx)
      const ys = FIB_LEVELS.map((f) => pr.y(fibPrice(d, f.l)))
      for (let i = 1; i < FIB_LEVELS.length; i++) {
        const y0 = ys[i - 1]
        const y1 = ys[i]
        if (y0 == null || y1 == null) continue
        ctx.fillStyle = alpha(FIB_LEVELS[i].color, 0.08)
        ctx.fillRect(x1, Math.min(y0, y1), x2 - x1, Math.abs(y1 - y0))
      }
      ctx.font = `11px ${FONT}`
      ctx.textBaseline = 'bottom'
      FIB_LEVELS.forEach((f, i) => {
        const y = ys[i]
        if (y == null) return
        ctx.strokeStyle = f.color
        ctx.setLineDash(dashOf(st.dash))
        ctx.lineWidth = st.width
        line(ctx, x1, y, x2, y)
        ctx.fillStyle = f.color
        ctx.fillText(`${f.l} (${fibPrice(d, f.l).toFixed(2)})`, x1 + 3, y - 2)
      })
      ctx.strokeStyle = alpha('#787b86', 0.8)
      ctx.setLineDash([4, 4])
      ctx.lineWidth = 1
      line(ctx, ax, ay, bx, by)
      break
    }
    case 'range': {
      const bx = pr.x(d.b.t)
      const by = pr.y(d.b.p)
      if (ax == null || ay == null || bx == null || by == null) break
      const up = d.b.p >= d.a.p
      const c = up ? '#2962ff' : '#ff6b5b'
      ctx.fillStyle = alpha(c, 0.15)
      ctx.fillRect(Math.min(ax, bx), Math.min(ay, by), Math.abs(bx - ax), Math.abs(by - ay))
      ctx.strokeStyle = c
      ctx.lineWidth = 1
      ctx.setLineDash([])
      const mx = (ax + bx) / 2
      const my = (ay + by) / 2
      line(ctx, mx, ay, mx, by)
      line(ctx, ax, my, bx, my)
      const dp = d.b.p - d.a.p
      const la = pr.lg(d.a.t)
      const lb = pr.lg(d.b.t)
      const bars = la != null && lb != null ? Math.round(lb - la) : 0
      const mins = Math.round((d.b.t - d.a.t) / 60)
      const dur = Math.abs(mins) >= 60 ? tr('{0}ч {1}м', Math.trunc(mins / 60), Math.abs(mins % 60)) : tr('{0}м', mins)
      const text = tr('{0}{1} ({2} т) · {3}% · {4} бар., {5}', dp >= 0 ? '+' : '', dp.toFixed(2), Math.round(dp * 4), ((dp / d.a.p) * 100).toFixed(2), bars, dur)
      label(ctx, mx, up ? Math.min(ay, by) - 14 : Math.max(ay, by) + 14, text, c)
      break
    }
    case 'long':
    case 'short': {
      const bx = pr.x(d.b.t)
      const sy = pr.y(d.stop)
      const ty = pr.y(d.target)
      if (ax == null || ay == null || bx == null || sy == null || ty == null) break
      const x1 = Math.min(ax, bx)
      const w = Math.abs(bx - ax)
      ctx.setLineDash([])
      ctx.fillStyle = 'rgba(191,245,73,0.2)'
      ctx.fillRect(x1, Math.min(ay, ty), w, Math.abs(ty - ay))
      ctx.fillStyle = 'rgba(255,107,91,0.2)'
      ctx.fillRect(x1, Math.min(ay, sy), w, Math.abs(sy - ay))
      const out = outcomeOf?.(d) ?? null
      if (out) {
        const ox = pr.x(out.t)
        if (ox != null) {
          const zy = out.hit === 'target' ? ty : sy
          ctx.fillStyle = out.hit === 'target' ? 'rgba(191,245,73,0.25)' : 'rgba(255,107,91,0.25)'
          ctx.fillRect(x1, Math.min(ay, zy), Math.max(0, ox - x1), Math.abs(zy - ay))
          ctx.strokeStyle = out.hit === 'target' ? '#bff549' : '#ff6b5b'
          ctx.setLineDash([3, 3])
          line(ctx, ox, Math.min(ay, zy), ox, Math.max(ay, zy))
          ctx.setLineDash([])
        }
      }
      ctx.strokeStyle = '#9598a1'
      ctx.lineWidth = 1
      line(ctx, x1, ay, x1 + w, ay)
      const r = positionR(d)
      const pts = (p: number) => tr('{0} п. ({1} т)', Math.abs(p - d.a.p).toFixed(2), Math.round(Math.abs(p - d.a.p) * 4))
      label(ctx, x1 + w / 2, ty + (ty < ay ? -12 : 12), tr('Тейк {0}', pts(d.target)), '#bff549')
      label(ctx, x1 + w / 2, sy + (sy < ay ? -12 : 12), tr('Стоп {0}', pts(d.stop)), '#ff6b5b')
      const res = out ? (out.hit === 'target' ? tr(' · тейк +{0}R', r?.toFixed(2)) : tr(' · стоп −1R')) : ''
      label(
        ctx,
        x1 + w / 2,
        ay + (ty < ay ? 12 : -12),
        `${d.kind === 'long' ? 'Long' : 'Short'} ${d.a.p.toFixed(2)} · R ${r == null ? '—' : r.toFixed(2)}${res}`,
        out ? (out.hit === 'target' ? '#5d7a1f' : '#a83a2e') : '#2a2e39',
      )
      break
    }
    case 'text': {
      if (ax == null || ay == null) break
      const size = [13, 16, 20, 26][Math.min(3, Math.max(0, st.width - 1))]
      ctx.fillStyle = st.color
      ctx.font = `${size}px ${FONT}`
      ctx.textBaseline = 'alphabetic'
      ctx.fillText(d.text, ax, ay)
      if (sel || hover) {
        const w = ctx.measureText(d.text).width
        ctx.strokeStyle = '#2962ff'
        ctx.lineWidth = 1
        ctx.setLineDash([])
        ctx.strokeRect(ax - 3, ay - size - 2, w + 6, size + 7)
      }
      break
    }
    case 'brush': {
      ctx.lineJoin = 'round'
      ctx.lineCap = 'round'
      ctx.beginPath()
      let started = false
      for (const q of d.pts) {
        const x = pr.x(q.t)
        const y = pr.y(q.p)
        if (x == null || y == null) continue
        if (!started) ctx.moveTo(x, y)
        else ctx.lineTo(x, y)
        started = true
      }
      ctx.stroke()
      break
    }
  }
  if (sel) {
    ctx.setLineDash([])
    for (const h of handles(d)) {
      const x = pr.x(h.t)
      const y = pr.y(h.p)
      if (x == null || y == null) continue
      ctx.beginPath()
      ctx.arc(d.kind === 'hline' ? Math.min(width - 60, Math.max(40, x)) : d.kind === 'vline' ? x : x, d.kind === 'vline' ? height / 2 : y, 4.5, 0, Math.PI * 2)
      ctx.fillStyle = '#0e0e0e'
      ctx.fill()
      ctx.strokeStyle = SEL
      ctx.lineWidth = 1.5
      ctx.stroke()
    }
  }
  ctx.restore()
}

function line(ctx: CanvasRenderingContext2D, x1: number, y1: number, x2: number, y2: number) {
  ctx.beginPath()
  ctx.moveTo(x1, y1)
  ctx.lineTo(x2, y2)
  ctx.stroke()
}

function luma(hex: string): number {
  const h = hex.replace("#", "")
  if (h.length !== 6) return 0
  const n = parseInt(h, 16)
  return (0.299 * ((n >> 16) & 255) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255
}

function label(ctx: CanvasRenderingContext2D, cx: number, cy: number, text: string, bg: string) {
  ctx.save()
  ctx.setLineDash([])
  ctx.font = `11px ${FONT}`
  const w = ctx.measureText(text).width + 10
  ctx.fillStyle = bg
  ctx.beginPath()
  ctx.roundRect(cx - w / 2, cy - 9, w, 18, 3)
  ctx.fill()
  // Светлая плашка (лайм) — тёмный текст, тёмная — белый.
  ctx.fillStyle = luma(bg) > 0.6 ? '#0e0e0e' : '#ffffff'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText(text, cx, cy + 0.5)
  ctx.restore()
}

function priceTag(ctx: CanvasRenderingContext2D, width: number, y: number, p: number, color: string) {
  const text = p.toFixed(2)
  ctx.font = '11px "Manrope Variable", sans-serif'
  const w = ctx.measureText(text).width + 8
  ctx.fillStyle = color
  ctx.fillRect(width - w, y - 9, w, 18)
  ctx.fillStyle = color.toLowerCase() === '#ffffff' || color.toLowerCase() === '#ffeb3b' ? '#000' : '#fff'
  ctx.textBaseline = 'middle'
  ctx.fillText(text, width - w + 4, y + 0.5)
}
