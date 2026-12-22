import { LOCALE, tr } from '../lib/i18n'
import { useCallback, useEffect, useRef, useState, type MouseEvent as ReactMouseEvent } from 'react'
import { CandlestickSeries, createChart, CrosshairMode, type CandlestickData, type IChartApi, type ISeriesApi, type UTCTimestamp } from 'lightweight-charts'
import {
  aggregate,
  bucketStart,
  concatSeries,
  isWeekend,
  lastSessionDate,
  nyFromParts,
  nyParts,
  shiftWeekday,
  stepEnd,
  TF_SEC,
  TFS,
  upperBound,
  type Bar,
  type Series,
  type TF,
} from '../lib/replay/bars'
import { loadIndex, loadMonth, type DataIndex } from '../lib/replay/data'
import {
  dragHandle,
  hitTest,
  isTwoPoint,
  logicalToTime,
  moveBy,
  newPosition,
  PALETTE,
  positionOutcome,
  snapToBar,
  styleOf,
  timeToLogical,
  type Drawing,
  type Handle,
  type Pt,
  type Style,
  type Tool,
} from '../lib/replay/drawings'
import { DrawingLayer, type LayerProj } from '../lib/replay/layer'
import { deleteDrawing, loadDrawings, saveDrawing } from '../lib/replay/store'
import { randomHex } from '../lib/ids'

const SYM = 'NQ'
const SPEEDS = [1, 2, 5, 10, 25, 60] // M1-баров в секунду
const POS_KEY = 'tj.replay'

// Набор инструментов TradingView / FX Replay, по группам, как левая панель TradingView:
// одна кнопка на группу (последний выбранный инструмент), стрелка справа — список группы. Горячие клавиши — как в TradingView.
// Иконки свои, в манере TradingView: 28×28, тонкая линия, точки-якоря кружками.
const o = (x: number, y: number, r = 1.8) => `M${x - r} ${y}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0`
type ToolDef = { tool: Tool; label: string; key?: string; icon: string }
const TOOL_GROUPS: { name: string; items: ToolDef[] }[] = [
  {
    name: tr('Линии'),
    items: [
      { tool: 'trend', label: tr('Трендовая линия'), key: 'Alt+T', icon: `M7.3 20.7 20.7 7.3${o(6, 22)}${o(22, 6)}` },
      { tool: 'ray', label: tr('Луч'), icon: `M7.3 20.7 11.7 16.3M14.3 13.7 25 3${o(6, 22)}${o(13, 15)}` },
      { tool: 'extended', label: tr('Продлённая линия'), icon: `M3 25l5.7-5.7M11.3 16.7l5.4-5.4M19.3 8.7 25 3${o(10, 18)}${o(18, 10)}` },
      { tool: 'arrow', label: tr('Стрелка'), icon: 'M6 22 21.5 6.5M13.5 6.5h8v8' },
      { tool: 'hline', label: tr('Горизонтальная линия'), key: 'Alt+H', icon: `M3 14h9.2M15.8 14H25${o(14, 14)}` },
      { tool: 'hray', label: tr('Горизонтальный луч'), key: 'Alt+J', icon: `M9.8 14H25${o(8, 14)}` },
      { tool: 'vline', label: tr('Вертикальная линия'), key: 'Alt+V', icon: `M14 3v9.2M14 15.8V25${o(14, 14)}` },
    ],
  },
  {
    name: tr('Фибоначчи'),
    items: [{ tool: 'fib', label: tr('Коррекция по Фибоначчи'), key: 'Alt+F', icon: `M4 6h20M4 11h20M4 16h20M4 21h20M7.3 19.7l13.4-11.4${o(6, 21)}${o(22, 7)}` }],
  },
  {
    name: tr('Фигуры'),
    items: [
      { tool: 'rect', label: tr('Прямоугольник'), key: 'Alt+Shift+R', icon: `M7.8 8h12.4M22 9.8v8.4M20.2 20H7.8M6 18.2V9.8${o(6, 8)}${o(22, 8)}${o(22, 20)}${o(6, 20)}` },
      { tool: 'brush', label: tr('Кисть'), icon: 'M5 22c3.5 0 4-3 6-6s4-2 6-5 3-5 6-6' },
    ],
  },
  {
    name: tr('Прогноз и измерения'),
    items: [
      { tool: 'long', label: tr('Длинная позиция'), icon: 'M5 5h18v9H5zM5 14h18v9H5zM14 12V7.5M11.5 10 14 7.5l2.5 2.5' },
      { tool: 'short', label: tr('Короткая позиция'), icon: 'M5 5h18v9H5zM5 14h18v9H5zM14 16v4.5M11.5 18l2.5 2.5 2.5-2.5' },
      { tool: 'range', label: tr('Диапазон цены и дат'), icon: 'M5 5h18v18H5zM14 8v12M11.5 10.5 14 8l2.5 2.5M8 14h12M17.5 11.5 20 14l-2.5 2.5' },
    ],
  },
  { name: tr('Текст'), items: [{ tool: 'text', label: tr('Текст'), icon: 'M7 8V6h14v2M14 6v16M11 22h6' }] },
]
const ALT_KEYS: Record<string, Tool> = { KeyT: 'trend', KeyH: 'hline', KeyJ: 'hray', KeyV: 'vline', KeyF: 'fib' }

interface Saved {
  date: string
  time: string
  tf: TF
  speed: number
  lastT?: number
  magnet?: boolean
  stay?: boolean
}

function readSaved(): Partial<Saved> {
  try {
    return JSON.parse(localStorage.getItem(POS_KEY) ?? '{}') as Partial<Saved>
  } catch {
    return {}
  }
}

const roundTick = (p: number) => Math.round(p * 4) / 4
const fmt = (p: number) => p.toFixed(2)

interface Drag {
  id: string
  part: Handle | 'body'
  from: Pt
  orig: Drawing
  moved: boolean
  isNew?: boolean
}
/** Одно действие для Ctrl+Z: что было и что стало (null — рисунка нет). */
type Op = { before: Drawing | null; after: Drawing | null }

/** Кнопки не забирают фокус: стрелки и пробел всегда управляют replay. */
const noFocus = (e: ReactMouseEvent) => e.preventDefault()

export function Replay() {
  const saved = useRef(readSaved()).current
  const boxRef = useRef<HTMLDivElement>(null)
  const clockRef = useRef<HTMLSpanElement>(null)
  const legendRef = useRef<HTMLDivElement>(null)
  const chartRef = useRef<IChartApi | null>(null)
  const seriesRef = useRef<ISeriesApi<'Candlestick'> | null>(null)
  const layer = useRef(new DrawingLayer()).current

  // Данные и курсор replay живут в ref: обновляются на каждом шаге без лишних рендеров.
  const st = useRef({
    index: null as DataIndex | null,
    months: [] as string[], // загруженные месяцы, по порядку
    parts: new Map<string, Series>(),
    s: null as Series | null,
    end: 0, // сколько M1-баров показано
    tf: (saved.tf ?? 'M5') as TF,
    bars: [] as Bar[], // свечи текущего ТФ
    starts: [] as number[], // их начала
    loadingNext: false,
    hovering: false,
    undo: [] as Op[][],
    redo: [] as Op[][],
  }).current

  const [tf, setTf] = useState<TF>(st.tf)
  const [date, setDate] = useState(saved.date ?? '')
  const [time, setTime] = useState(saved.time ?? '09:30')
  const [speed, setSpeed] = useState(saved.speed ?? 5)
  const [playing, setPlaying] = useState(false)
  const [tool, setTool] = useState<Tool | null>(null)
  const [magnet, setMagnet] = useState(saved.magnet ?? false)
  const [stay, setStay] = useState(saved.stay ?? false)
  const [hidden, setHidden] = useState(false)
  const [sel, setSel] = useState<Drawing | null>(null)
  const [count, setCount] = useState(0)
  const [status, setStatus] = useState<string>(tr('Загрузка данных…'))
  const [textEdit, setTextEdit] = useState<{ x: number; y: number; pt: Pt; id?: string; value: string } | null>(null)

  const toolRef = useRef(tool)
  const magnetRef = useRef(magnet)
  const stayRef = useRef(stay)
  useEffect(() => {
    toolRef.current = tool
    magnetRef.current = magnet
    stayRef.current = stay
  }, [tool, magnet, stay])
  const pending = useRef<Pt | null>(null)
  const drag = useRef<Drag | null>(null)
  const brush = useRef<Drawing | null>(null)
  const textOpen = useRef(false)

  const persist = useCallback((patch: Partial<Saved>) => localStorage.setItem(POS_KEY, JSON.stringify({ ...readSaved(), ...patch })), [])

  // ---------- проекция для рисунков ----------
  const proj = useCallback((): (LayerProj & { toPt(x: number, y: number, o?: { snap?: boolean; free?: boolean }): Pt | null }) | null => {
    const chart = chartRef.current
    const series = seriesRef.current
    if (!chart || !series) return null
    const ts = chart.timeScale()
    const period = TF_SEC[st.tf]
    const lg = (t: number) => timeToLogical(st.starts, period, t)
    // Lightweight Charts считает координату только для целого индекса бара (дробный даёт 0) —
    // дробную часть интерполируем сами: рисунок с M1 на H1 встаёт внутрь свечи, а не к краю.
    const at = (i: number) => ts.logicalToCoordinate(i as never) as number | null
    const lx = (l: number) => {
      const i = Math.floor(l)
      const x0 = at(i)
      if (x0 == null) return null
      if (l === i) return x0
      const x1 = at(i + 1)
      return x1 == null ? x0 : x0 + (x1 - x0) * (l - i)
    }
    const xl = (x: number) => {
      const i = ts.coordinateToLogical(x) as number | null
      if (i == null) return null
      const x0 = at(Math.round(i))
      const x1 = at(Math.round(i) + 1)
      return x0 == null || x1 == null || x1 === x0 ? i : Math.round(i) + (x - x0) / (x1 - x0)
    }
    return {
      lg,
      x: (t: number) => {
        const l = lg(t)
        return l == null ? null : lx(l)
      },
      y: (p: number) => series.priceToCoordinate(p) as number | null,
      width: ts.width(),
      height: boxRef.current?.clientHeight,
      // Точка по мыши: время — к началу ближайшей свечи (как якоря TradingView), цена — к тику;
      // с магнитом — к ближайшей O/H/L/C этой свечи.
      toPt: (x, y, o = {}) => {
        const l = xl(x)
        const p = series.coordinateToPrice(y)
        if (l == null || p == null) return null
        const li = o.free ? l : Math.round(l)
        const t = logicalToTime(st.starts, period, li)
        if (t == null) return null
        const price = o.snap ? snapToBar(p, st.bars[Math.round(l)]) : roundTick(p)
        return { t: Math.round(t), p: price }
      },
    }
  }, [st])

  const redraw = useCallback(() => {
    layer.proj = proj()
    layer.update()
  }, [layer, proj])

  // ---------- легенда и часы (напрямую в DOM: на Play это 60 раз в секунду) ----------
  const showLegend = useCallback(
    (b: { open: number; high: number; low: number; close: number } | null | undefined) => {
      const el = legendRef.current
      if (!el) return
      if (!b) {
        el.textContent = ''
        return
      }
      const ch = b.close - b.open
      const cls = ch >= 0 ? 'text-[#bff549]' : 'text-[#ff6b5b]'
      el.innerHTML = `<span class="text-mute">NQ · ${st.tf}</span>  O <span class="${cls}">${fmt(b.open)}</span>  H <span class="${cls}">${fmt(b.high)}</span>  L <span class="${cls}">${fmt(b.low)}</span>  C <span class="${cls}">${fmt(b.close)}</span>  <span class="${cls}">${ch >= 0 ? '+' : ''}${fmt(ch)}</span>`
    },
    [st],
  )

  const updateClock = useCallback(() => {
    const s = st.s
    const el = clockRef.current
    const atEnd = !!s && st.end >= s.t.length && st.months[st.months.length - 1] === st.index?.months[st.index.months.length - 1].m
    if (el) el.textContent = s && st.end > 0 ? (({ date: d, time: t }) => `${d} ${t} NY${atEnd ? tr(' · конец данных') : ""}`)(nyParts(s.t[st.end - 1] + 60)) : ""
    if (!st.hovering) showLegend(st.bars[st.bars.length - 1])
  }, [st, showLegend])

  // ---------- отрисовка свечей ----------
  const toData = (b: Bar) => ({ time: b.time as UTCTimestamp, open: b.open, high: b.high, low: b.low, close: b.close })

  const renderFull = useCallback(
    (fit: boolean) => {
      const s = st.s
      const series = seriesRef.current
      const chart = chartRef.current
      if (!s || !series || !chart) return
      const bars = aggregate(s, st.end, st.tf)
      st.bars = bars
      st.starts = bars.map((b) => b.start)
      series.setData(bars.map(toData))
      if (fit) {
        series.priceScale().applyOptions({ autoScale: true })
        if (bars.length) chart.timeScale().setVisibleLogicalRange({ from: bars.length - 120, to: bars.length + 15 })
      }
      updateClock()
      redraw()
    },
    [st, redraw, updateClock],
  )

  /** Показать M1-бары до newEnd (только вперёд) — обновить последние свечи без полной перерисовки. */
  const advanceTo = useCallback(
    (newEnd: number) => {
      const s = st.s
      const series = seriesRef.current
      if (!s || !series || newEnd <= st.end) return
      // С начала свечи, которая сейчас последняя: её надо дорисовать.
      let i = Math.max(0, st.end - 1)
      const b0 = bucketStart(s.t[i], st.tf)
      while (i > 0 && bucketStart(s.t[i - 1], st.tf) === b0) i--
      const bars = aggregate(s, newEnd, st.tf, st.end > 0 ? i : 0)
      st.end = newEnd
      for (const b of bars) {
        series.update(toData(b))
        if (st.starts[st.starts.length - 1] === b.start) st.bars[st.bars.length - 1] = b
        else {
          st.starts.push(b.start)
          st.bars.push(b)
        }
      }
      updateClock()
      redraw()
      persist({ lastT: s.t[newEnd - 1] })
    },
    [st, redraw, updateClock, persist],
  )

  // ---------- данные ----------
  const loadRange = useCallback(
    async (from: number, to: number) => {
      const idx = st.index!
      const keys = idx.months.slice(Math.max(0, from), Math.min(idx.months.length, to + 1)).map((m) => m.m)
      await Promise.all(
        keys.map(async (k) => {
          if (!st.parts.has(k)) st.parts.set(k, await loadMonth(SYM, k))
        }),
      )
      st.months = keys
      st.s = concatSeries(keys.map((k) => st.parts.get(k)!))
    },
    [st],
  )

  /** Догрузить следующий месяц, когда курсор подходит к концу загруженного. */
  const ensureAhead = useCallback(async () => {
    const s = st.s
    const idx = st.index
    if (!s || !idx || st.loadingNext || s.t.length - st.end > 3000) return
    const i = idx.months.findIndex((m) => m.m === st.months[st.months.length - 1])
    if (i < 0 || i >= idx.months.length - 1) return
    st.loadingNext = true
    try {
      const k = idx.months[i + 1].m
      st.parts.set(k, await loadMonth(SYM, k))
      st.months = [...st.months, k]
      st.s = concatSeries(st.months.map((m) => st.parts.get(m)!))
    } finally {
      st.loadingNext = false
    }
  }, [st])

  const historyMonths = (t: TF) => (t === 'D' ? 12 : t === 'H4' ? 6 : t === 'H1' ? 3 : 2)

  const startAt = useCallback(
    async (d: string, tm: string, lastT?: number) => {
      const idx = st.index
      if (!idx || !d) return
      setPlaying(false)
      const startNy = nyFromParts(d, tm)
      const key = d.slice(0, 7)
      let i = idx.months.findIndex((m) => m.m === key)
      if (i < 0) i = key < idx.months[0].m ? 0 : idx.months.length - 1
      setStatus(tr('Загрузка…'))
      try {
        await loadRange(i - historyMonths(st.tf), i + 1)
      } catch (e) {
        setStatus(tr('Не удалось прочитать бары: {0}', (e as Error).message))
        return
      }
      const s = st.s!
      // Показаны только бары строго до старта (или до сохранённой позиции).
      st.end = lastT != null && lastT >= startNy ? upperBound(s.t, lastT) : upperBound(s.t, startNy - 1)
      setStatus('')
      setDate(d)
      setTime(tm)
      persist({ date: d, time: tm, lastT: st.end > 0 ? s.t[st.end - 1] : undefined })
      renderFull(true)
      void ensureAhead()
    },
    [st, loadRange, renderFull, ensureAhead, persist],
  )

  const step = useCallback(
    (oneMinute: boolean) => {
      const s = st.s
      if (!s) return false
      if (st.end >= s.t.length) {
        void ensureAhead()
        return false
      }
      advanceTo(oneMinute ? st.end + 1 : stepEnd(s, st.end, st.tf))
      void ensureAhead()
      return true
    },
    [st, advanceTo, ensureAhead],
  )

  const stepBack = useCallback(() => {
    if (!st.s || st.end <= 1) return
    st.end -= 1
    persist({ lastT: st.s.t[st.end - 1] })
    renderFull(false)
  }, [st, renderFull, persist])

  // ---------- рисунки: изменения с отменой ----------
  const syncSel = useCallback(() => {
    setSel(layer.drawings.find((d) => d.id === layer.selected) ?? null)
    setCount(layer.drawings.length)
  }, [layer])

  const applyOps = useCallback(
    (ops: Op[], dir: 'do' | 'undo') => {
      const list = dir === 'do' ? ops : [...ops].reverse()
      for (const op of list) {
        const from = dir === 'do' ? op.before : op.after
        const to = dir === 'do' ? op.after : op.before
        const id = (to ?? from)!.id
        if (to) {
          const i = layer.drawings.findIndex((x) => x.id === id)
          layer.drawings = i >= 0 ? layer.drawings.map((x) => (x.id === id ? to : x)) : [...layer.drawings, to]
          void saveDrawing(to)
        } else {
          layer.drawings = layer.drawings.filter((x) => x.id !== id)
          void deleteDrawing(id)
          if (layer.selected === id) layer.selected = null
        }
      }
      redraw()
      syncSel()
    },
    [layer, redraw, syncSel],
  )

  const change = useCallback(
    (ops: Op[]) => {
      if (!ops.length) return
      applyOps(ops, 'do')
      st.undo.push(ops)
      if (st.undo.length > 200) st.undo.shift()
      st.redo = []
    },
    [applyOps, st],
  )

  const undo = useCallback(() => {
    const ops = st.undo.pop()
    if (!ops) return
    applyOps(ops, 'undo')
    st.redo.push(ops)
  }, [applyOps, st])

  const redoFn = useCallback(() => {
    const ops = st.redo.pop()
    if (!ops) return
    applyOps(ops, 'do')
    st.undo.push(ops)
  }, [applyOps, st])

  const select = useCallback(
    (id: string | null) => {
      layer.selected = id
      redraw()
      syncSel()
    },
    [layer, redraw, syncSel],
  )

  const removeSelected = useCallback(() => {
    const d = layer.drawings.find((x) => x.id === layer.selected)
    if (d) change([{ before: d, after: null }])
  }, [layer, change])

  const restyle = useCallback(
    (patch: Partial<Style>) => {
      const d = layer.drawings.find((x) => x.id === layer.selected)
      if (d) change([{ before: d, after: { ...d, style: { ...styleOf(d), ...patch } } }])
    },
    [layer, change],
  )

  const cancel = useCallback(() => {
    if (pending.current || toolRef.current) {
      pending.current = null
      layer.preview = null
      setTool(null)
      redraw()
      return
    }
    select(null)
  }, [layer, select, redraw])

  // ---------- создание графика ----------
  useEffect(() => {
    const el = boxRef.current!
    const chart = createChart(el, {
      autoSize: true,
      layout: { background: { color: '#000000' }, textColor: '#878787', fontFamily: "'Manrope Variable', system-ui, sans-serif", fontSize: 11, attributionLogo: true },
      grid: { vertLines: { visible: false }, horzLines: { visible: false } },
      crosshair: { mode: CrosshairMode.Normal, vertLine: { color: '#555', labelBackgroundColor: '#2a2e39' }, horzLine: { color: '#555', labelBackgroundColor: '#2a2e39' } },
      rightPriceScale: { borderColor: '#1d1d1d' },
      timeScale: { borderColor: '#1d1d1d', timeVisible: true, secondsVisible: false, rightOffset: 15, shiftVisibleRangeOnNewBar: true },
      localization: { locale: LOCALE, priceFormatter: (p: number) => p.toFixed(2) },
    })
    const series = chart.addSeries(CandlestickSeries, {
      upColor: '#bff549',
      downColor: '#ff6b5b',
      borderVisible: false,
      wickUpColor: '#bff549',
      wickDownColor: '#ff6b5b',
      priceFormat: { type: 'price', precision: 2, minMove: 0.25 },
    })
    series.attachPrimitive(layer)
    chartRef.current = chart
    seriesRef.current = series
    // Для проверки в dev-сервере (в сборку не попадает).
    if (import.meta.env.DEV) Object.assign(window, { __replay: { st, layer, chart, series } })
    layer.outcome = (d) => (st.s ? positionOutcome(st.s, st.end, d) : null)
    layer.breaks = () => {
      if (st.tf === 'D' || !st.starts.length) return []
      const ts = chart.timeScale()
      const r = ts.getVisibleLogicalRange()
      if (!r) return []
      const xs: number[] = []
      const from = Math.max(1, Math.floor(r.from))
      const to = Math.min(st.starts.length - 1, Math.ceil(r.to))
      for (let i = from; i <= to; i++)
        if (bucketStart(st.starts[i], 'D') !== bucketStart(st.starts[i - 1], 'D')) {
          const x0 = ts.logicalToCoordinate((i - 1) as never)
          const x1 = ts.logicalToCoordinate(i as never)
          if (x0 != null && x1 != null) xs.push((x0 + x1) / 2)
        }
      return xs
    }
    const onRange = () => redraw()
    chart.timeScale().subscribeVisibleLogicalRangeChange(onRange)
    const onCross = (p: { seriesData: Map<unknown, unknown>; point?: { x: number; y: number } }) => {
      const b = p.seriesData.get(series) as CandlestickData | undefined
      st.hovering = !!(p.point && b)
      showLegend(b ?? st.bars[st.bars.length - 1])
    }
    chart.subscribeCrosshairMove(onCross as never)

    let alive = true
    void (async () => {
      try {
        const idx = await loadIndex(SYM)
        if (!alive) return
        st.index = idx
        layer.drawings = await loadDrawings(SYM)
        setCount(layer.drawings.length)
        // По умолчанию — последняя полноценная сессия (не выходной и не последний день файла).
        const last = idx.months[idx.months.length - 1]
        const lastS = await loadMonth(SYM, last.m)
        const lastDay = lastSessionDate(lastS) ?? nyParts(lastS.t[lastS.t.length - 1]).date
        let d = saved.date ?? lastDay
        let lastT = saved.lastT
        if (isWeekend(d) || d > lastDay) {
          d = lastDay
          lastT = undefined
        }
        await startAt(d, saved.time ?? '09:30', lastT)
      } catch {
        if (alive) setStatus(tr('Нет данных: файлы баров не найдены в «Документы/Trading Journal Data/replay/NQ».'))
      }
    })()
    return () => {
      alive = false
      chart.timeScale().unsubscribeVisibleLogicalRangeChange(onRange)
      chart.unsubscribeCrosshairMove(onCross as never)
      chart.remove()
      chartRef.current = null
      seriesRef.current = null
    }
    // Один раз на монтирование.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // ---------- Play ----------
  useEffect(() => {
    if (!playing) return
    const id = window.setInterval(() => {
      if (!step(true) && !st.loadingNext) setPlaying(false)
    }, 1000 / speed)
    return () => window.clearInterval(id)
  }, [playing, speed, step, st])

  const changeTf = (t: TF) => {
    st.tf = t
    setTf(t)
    persist({ tf: t })
    const idx = st.index
    const s = st.s
    if (!idx || !s || st.end <= 0) return renderFull(true)
    const lastT = s.t[st.end - 1]
    const ci = idx.months.findIndex((m) => m.m === nyParts(lastT).date.slice(0, 7))
    const fi = idx.months.findIndex((m) => m.m === st.months[0])
    const li = idx.months.findIndex((m) => m.m === st.months[st.months.length - 1])
    if (ci >= 0 && fi >= 0 && ci - fi < historyMonths(t)) {
      // Старшему ТФ нужно больше истории: догружаем назад, позицию держим по времени.
      void loadRange(ci - historyMonths(t), Math.max(li, ci + 1)).then(() => {
        st.end = upperBound(st.s!.t, lastT)
        renderFull(true)
      })
    } else renderFull(true)
  }

  const jumpDay = (dir: 1 | -1) => {
    if (!date) return
    persist({ lastT: undefined })
    void startAt(shiftWeekday(date, dir), time)
  }

  // ---------- рисунки: мышь ----------
  useEffect(() => {
    const el = boxRef.current!
    const local = (e: MouseEvent) => {
      const r = el.getBoundingClientRect()
      return { x: e.clientX - r.left, y: e.clientY - r.top }
    }
    const inPane = (x: number, y: number) => {
      const p = proj()
      const ts = chartRef.current?.timeScale()
      return p != null && x >= 0 && x < p.width && y >= 0 && y < el.clientHeight - (ts?.height() ?? 0)
    }
    const snapOn = (e: MouseEvent) => magnetRef.current !== e.ctrlKey // Ctrl — временно наоборот (как в TradingView)
    const build = (t: Tool, a: Pt, b: Pt): Drawing => {
      const base = { id: `d-${randomHex(5)}`, sym: SYM }
      if (isTwoPoint(t)) return { ...base, kind: t, a, b }
      if (t === 'long' || t === 'short') {
        const series = seriesRef.current!
        const h = el.clientHeight
        const top = series.coordinateToPrice(0) ?? a.p
        const bot = series.coordinateToPrice(h) ?? a.p
        return newPosition(t, a, roundTick(Math.abs(top - bot) * 0.05), TF_SEC[st.tf], base)
      }
      if (t === 'brush') return { ...base, kind: 'brush', a, pts: [a] }
      return { ...base, kind: t as 'hline' | 'hray' | 'vline', a }
    }
    const finishTool = (d: Drawing) => {
      pending.current = null
      layer.preview = null
      change([{ before: null, after: d }])
      if (!stayRef.current) setTool(null)
      select(d.id)
    }
    const hit = (x: number, y: number) => {
      const p = proj()
      if (!p || layer.hidden) return null
      const cur = layer.drawings.find((d) => d.id === layer.selected)
      if (cur) {
        const h = hitTest(cur, p, x, y, true)
        if (h) return { d: cur, part: h }
      }
      for (let i = layer.drawings.length - 1; i >= 0; i--) {
        const h = hitTest(layer.drawings[i], p, x, y, false)
        if (h) return { d: layer.drawings[i], part: h }
      }
      return null
    }

    const onDown = (e: MouseEvent) => {
      if (e.button !== 0) return
      const { x, y } = local(e)
      if (!inPane(x, y)) return
      const p = proj()
      const t = toolRef.current
      const pt = p?.toPt(x, y, { snap: snapOn(e), free: t === 'brush' })
      if (!p || !pt) return
      if (t) {
        e.stopPropagation()
        e.preventDefault()
        if (t === 'text') {
          textOpen.current = true
          setTextEdit({ x, y, pt, value: '' })
          if (!stayRef.current) setTool(null)
          return
        }
        if (t === 'brush') {
          brush.current = build('brush', pt, pt)
          layer.preview = brush.current
          redraw()
          return
        }
        if (!isTwoPoint(t)) return finishTool(build(t, pt, pt))
        if (!pending.current) {
          pending.current = pt
          layer.preview = build(t, pt, pt)
          redraw()
        } else finishTool(build(t, pending.current, pt))
        return
      }
      const h = hit(x, y)
      if (h) {
        e.stopPropagation()
        e.preventDefault()
        let d = h.d
        let isNew = false
        // Ctrl + перетаскивание — копия (как в TradingView).
        if (e.ctrlKey && h.part === 'body') {
          d = { ...d, id: `d-${randomHex(5)}` }
          layer.drawings = [...layer.drawings, d]
          isNew = true
        }
        select(d.id)
        drag.current = { id: d.id, part: h.part, from: p.toPt(x, y, { free: true }) ?? pt, orig: d, moved: false, isNew }
      } else if (layer.selected) select(null)
    }

    const onMove = (e: MouseEvent) => {
      const { x, y } = local(e)
      const p = proj()
      if (!p) return
      const dr = drag.current
      if (dr) {
        const pt = dr.part === 'body' ? p.toPt(x, y, { free: true }) : p.toPt(x, y, { snap: snapOn(e) })
        if (!pt) return
        dr.moved = true
        const d = dr.part === 'body' ? moveBy(dr.orig, Math.round(pt.t - dr.from.t), roundTick(pt.p - dr.from.p)) : dragHandle(dr.orig, dr.part, pt)
        layer.drawings = layer.drawings.map((q) => (q.id === d.id ? d : q))
        redraw()
        return
      }
      const b = brush.current
      if (b && b.kind === 'brush') {
        const pt = p.toPt(x, y, { free: true })
        const lx = p.x(b.pts[b.pts.length - 1].t)
        const ly = p.y(b.pts[b.pts.length - 1].p)
        if (pt && (lx == null || ly == null || Math.hypot(x - lx, y - ly) > 3)) {
          b.pts = [...b.pts, pt]
          redraw()
        }
        return
      }
      const t = toolRef.current
      if (t && pending.current) {
        const pt = p.toPt(x, y, { snap: snapOn(e) })
        if (pt) {
          layer.preview = build(t, pending.current, pt)
          layer.preview.id = 'preview'
          redraw()
        }
        return
      }
      if (e.target instanceof Node && !el.contains(e.target)) return
      const h = !t && inPane(x, y) ? hit(x, y) : null
      const id = h?.d.id ?? null
      el.style.cursor = t ? 'crosshair' : h ? (h.part === 'body' ? 'move' : 'pointer') : ''
      if (layer.hovered !== id) {
        layer.hovered = id
        redraw()
      }
    }

    const onUp = (e: MouseEvent) => {
      const dr = drag.current
      if (dr) {
        drag.current = null
        const d = layer.drawings.find((q) => q.id === dr.id)
        if (!d) return
        if (dr.isNew) {
          // копия: в истории — как создание
          layer.drawings = layer.drawings.filter((q) => q.id !== d.id)
          change([{ before: null, after: d }])
        } else if (dr.moved) {
          layer.drawings = layer.drawings.map((q) => (q.id === d.id ? dr.orig : q))
          change([{ before: dr.orig, after: d }])
        }
        return
      }
      const b = brush.current
      if (b) {
        brush.current = null
        layer.preview = null
        if (b.kind === 'brush' && b.pts.length > 1) finishTool(b)
        else redraw()
        return
      }
      // Протянули мышью при создании двухточечного инструмента — завершаем на отпускании.
      const t = toolRef.current
      if (t && pending.current && isTwoPoint(t)) {
        const p = proj()
        const { x, y } = local(e)
        const pt = p?.toPt(x, y, { snap: snapOn(e) })
        const ax = p?.x(pending.current.t)
        const ay = p?.y(pending.current.p)
        if (pt && ax != null && ay != null && Math.hypot(x - ax, y - ay) > 6) finishTool(build(t, pending.current, pt))
      }
    }

    const onDbl = (e: MouseEvent) => {
      const { x, y } = local(e)
      const h = hit(x, y)
      if (h && h.d.kind === 'text') {
        e.stopPropagation()
        const p = proj()
        textOpen.current = true
        setTextEdit({ x: p?.x(h.d.a.t) ?? x, y: p?.y(h.d.a.p) ?? y, pt: h.d.a, id: h.d.id, value: h.d.text })
      }
    }

    el.addEventListener('mousedown', onDown, true)
    el.addEventListener('dblclick', onDbl, true)
    window.addEventListener('mousemove', onMove)
    window.addEventListener('mouseup', onUp)
    return () => {
      el.removeEventListener('mousedown', onDown, true)
      el.removeEventListener('dblclick', onDbl, true)
      window.removeEventListener('mousemove', onMove)
      window.removeEventListener('mouseup', onUp)
    }
  }, [layer, proj, redraw, change, select, st])

  // Смена инструмента сбрасывает недорисованное.
  useEffect(() => {
    pending.current = null
    layer.preview = null
    redraw()
  }, [tool, layer, redraw])

  useEffect(() => {
    layer.hidden = hidden
    redraw()
  }, [hidden, layer, redraw])

  // ---------- клавиатура ----------
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tg = e.target as Element | null
      if (tg?.closest?.('input, textarea, select, [contenteditable]')) return
      const mod = e.ctrlKey || e.metaKey
      if (mod && e.code === 'KeyZ') {
        e.preventDefault()
        return e.shiftKey ? redoFn() : undo()
      }
      if (mod && e.code === 'KeyY') {
        e.preventDefault()
        return redoFn()
      }
      if (e.key === 'Escape') return cancel()
      if ((e.key === 'Delete' || e.key === 'Backspace') && layer.selected) {
        e.preventDefault()
        return removeSelected()
      }
      if (e.key === 'ArrowRight') {
        e.preventDefault()
        setPlaying(false)
        return void step(e.shiftKey)
      }
      if (e.key === 'ArrowLeft' && e.shiftKey) {
        e.preventDefault()
        setPlaying(false)
        return stepBack()
      }
      if (e.key === ' ') {
        e.preventDefault()
        return setPlaying((p) => !p)
      }
      if (e.altKey) {
        const t = e.code === 'KeyR' && e.shiftKey ? 'rect' : ALT_KEYS[e.code]
        if (t) {
          e.preventDefault()
          setTool(t)
        }
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [cancel, removeSelected, step, stepBack, undo, redoFn, layer])

  const finishText = (keep: boolean) => {
    // Enter и потеря фокуса приходят оба — сохраняем один раз.
    if (!textOpen.current) return
    textOpen.current = false
    const te = textEdit
    setTextEdit(null)
    if (!te || !keep) return
    const text = te.value.trim()
    const old = te.id ? layer.drawings.find((q) => q.id === te.id) : undefined
    if (!text) {
      if (old) change([{ before: old, after: null }])
      return
    }
    const d: Drawing = old && old.kind === 'text' ? { ...old, text } : { id: `d-${randomHex(5)}`, sym: SYM, kind: 'text', a: te.pt, text }
    change([{ before: old ?? null, after: d }])
    select(d.id)
  }

  const removeAll = () => {
    const ops = layer.drawings.map((d) => ({ before: d, after: null }))
    change(ops)
  }

  const selStyle = sel ? styleOf(sel) : null
  const styled = sel && sel.kind !== 'long' && sel.kind !== 'short' && sel.kind !== 'range'

  return (
    <div className="flex h-[calc(100dvh-7rem-var(--tb))] min-h-[480px] flex-col gap-3 md:h-[calc(100dvh-2rem-var(--tb))]">
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="mr-1 text-[22px] font-semibold">Replay</h1>
        <div role="radiogroup" aria-label={tr('Таймфрейм')} className="flex gap-0.5 rounded-[10px] border border-white/[0.08] bg-white/[0.02] p-0.5">
          {TFS.map((t) => (
            <button
              key={t}
              type="button"
              role="radio"
              aria-checked={tf === t}
              onMouseDown={noFocus}
              onClick={() => changeTf(t)}
              className={`num h-8 rounded-[8px] px-2.5 text-xs ${tf === t ? 'bg-white/[0.09] text-fg' : 'text-mute hover:text-fg'}`}
            >
              {t}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-1.5">
          <IconBtn label={tr('Шаг назад на 1 минуту (Shift+←)')} onClick={() => { setPlaying(false); stepBack() }} d="M12 5 7 10l5 5" />
          <IconBtn label={playing ? tr('Пауза (Пробел)') : tr('Play (Пробел)')} onClick={() => setPlaying((p) => !p)} d={playing ? 'M7 5v10M13 5v10' : 'M7 5l8 5-8 5z'} accent />
          <IconBtn label={tr('Шаг вперёд на 1 бар (→; Shift+→ — 1 минута)')} onClick={() => { setPlaying(false); step(false) }} d="M8 5l5 5-5 5" />
          <select
            value={speed}
            onChange={(e) => {
              setSpeed(Number(e.target.value))
              persist({ speed: Number(e.target.value) })
              e.currentTarget.blur()
            }}
            aria-label={tr('Скорость')}
            className={ctl}
          >
            {SPEEDS.map((s) => (
              <option key={s} value={s}>
                {s}{tr(' мин/с')}
              </option>
            ))}
          </select>
          <span ref={clockRef} className="num ml-1 text-xs text-mute" data-testid="replay-clock" />
        </div>
        <form
          className="ml-auto flex items-center gap-1.5"
          onSubmit={(e) => {
            e.preventDefault()
            persist({ lastT: undefined })
            void startAt(date, time)
            ;(document.activeElement as HTMLElement | null)?.blur()
          }}
        >
          <IconBtn label={tr('Предыдущий день')} onClick={() => jumpDay(-1)} d="M12 5 7 10l5 5" />
          <input type="date" value={date} onChange={(e) => setDate(e.target.value)} aria-label={tr('Дата старта')} className={ctl} />
          <IconBtn label={tr('Следующий день')} onClick={() => jumpDay(1)} d="M8 5l5 5-5 5" />
          <input type="time" value={time} onChange={(e) => setTime(e.target.value)} aria-label={tr('Время старта (NY)')} className={ctl} />
          <button type="submit" className={`${ctl} hover:text-fg`}>
            {tr('Начать')}
          </button>
        </form>
      </div>

      <div className="flex min-h-0 flex-1 gap-2">
        <div className="relative z-20 flex flex-col items-center gap-0.5 rounded-[12px] border border-line bg-panel p-1" role="toolbar" aria-label={tr('Рисование')}>
          <ToolBtn label={tr('Курсор — перекрестие (Esc)')} on={tool === null} onClick={() => setTool(null)} d="M14 4v8M14 16v8M4 14h8M16 14h8" />
          <span className="mx-1.5 my-1 h-px bg-line" />
          {TOOL_GROUPS.map((g) => (
            <ToolGroup key={g.name} group={g} tool={tool} onPick={(t) => setTool((cur) => (cur === t ? null : t))} />
          ))}
          <span className="mx-1.5 my-1 h-px bg-line" />
          <ToolBtn
            label={tr('Магнит: точки к O/H/L/C свечи (Ctrl — временно)')}
            on={magnet}
            onClick={() => {
              setMagnet((m) => !m)
              persist({ magnet: !magnet })
            }}
            d="M8 5v9a6 6 0 0 0 12 0V5h-4v9a2 2 0 0 1-4 0V5zM8 9h4M16 9h4"
          />
          <ToolBtn
            label={tr('Оставаться в режиме рисования')}
            on={stay}
            onClick={() => {
              setStay((v) => !v)
              persist({ stay: !stay })
            }}
            d="M6 21l1.5-5L18 5.5l3.5 3.5L11 19.5zM16 7.5l3.5 3.5M9 13v-2.5a3 3 0 0 1 6 0"
          />
          <ToolBtn label={hidden ? tr('Показать рисунки') : tr('Скрыть рисунки')} on={hidden} onClick={() => setHidden((h) => !h)} d={hidden ? 'M4 14s4-7 10-7 10 7 10 7-4 7-10 7-10-7-10-7zM6 22 22 6' : 'M4 14s4-7 10-7 10 7 10 7-4 7-10 7-10-7-10-7zM14 14m-3 0a3 3 0 1 0 6 0a3 3 0 1 0-6 0'} />
          <ToolBtn label={tr('Удалить все рисунки (Ctrl+Z — вернуть)')} disabled={!count} onClick={removeAll} d="M7 9h14M11.5 9V6.5h5V9M9 9l1 13h8l1-13M12.5 12.5v6M15.5 12.5v6" danger />
        </div>

        <div className="relative min-w-0 flex-1 overflow-hidden rounded-[12px] border border-line">
          <div ref={boxRef} className="absolute inset-0" data-testid="replay-chart" />
          <div ref={legendRef} className="num pointer-events-none absolute top-2 left-3 z-10 text-[11px] whitespace-pre text-faint" data-testid="replay-legend" />
          {sel && selStyle ? (
            <div
              className="absolute top-8 left-1/2 z-20 flex -translate-x-1/2 items-center gap-1 whitespace-nowrap rounded-[10px] border border-line bg-[#161616] p-1 shadow-[0_8px_24px_rgba(0,0,0,0.4)]"
              role="toolbar"
              aria-label={tr('Свойства рисунка')}
              onMouseDown={noFocus}
            >
              {styled && sel.kind !== 'fib'
                ? PALETTE.map((c) => (
                    <button
                      key={c}
                      type="button"
                      title={c}
                      aria-label={tr('Цвет {0}', c)}
                      onClick={() => restyle({ color: c })}
                      className={`size-6 rounded-[6px] border ${selStyle.color === c ? 'border-white' : 'border-transparent'}`}
                      style={{ background: c }}
                    />
                  ))
                : null}
              {styled ? (
                <>
                  <span className="mx-1 h-5 w-px bg-line" />
                  {[1, 2, 3, 4].map((w) => (
                    <button
                      key={w}
                      type="button"
                      title={sel.kind === 'text' ? tr('Размер {0}', w) : tr('Толщина {0}', w)}
                      onClick={() => restyle({ width: w })}
                      className={`flex h-6 w-7 items-center justify-center rounded-[6px] ${selStyle.width === w ? 'bg-white/[0.1]' : 'hover:bg-white/[0.05]'}`}
                    >
                      <span className="block w-4 rounded bg-mute" style={{ height: w }} />
                    </button>
                  ))}
                  {sel.kind !== 'text' ? (
                    <>
                      <span className="mx-1 h-5 w-px bg-line" />
                      {([0, 1, 2] as const).map((k) => (
                        <button
                          key={k}
                          type="button"
                          title={[tr('Сплошная'), tr('Пунктир'), tr('Точки')][k]}
                          onClick={() => restyle({ dash: k })}
                          className={`flex h-6 w-7 items-center justify-center rounded-[6px] ${selStyle.dash === k ? 'bg-white/[0.1]' : 'hover:bg-white/[0.05]'}`}
                        >
                          <svg width="18" height="4" aria-hidden="true">
                            <line x1="0" y1="2" x2="18" y2="2" stroke="#b0b0b0" strokeWidth="2" strokeDasharray={k === 1 ? '5 3' : k === 2 ? '1.5 2.5' : undefined} />
                          </svg>
                        </button>
                      ))}
                    </>
                  ) : null}
                </>
              ) : null}
              {sel.kind === 'rect' ? (
                <button
                  type="button"
                  title={tr('Продлить вправо')}
                  onClick={() => restyle({ extend: !selStyle.extend })}
                  className={`h-6 rounded-[6px] px-2 text-[11px] ${selStyle.extend ? 'bg-white/[0.1] text-fg' : 'text-mute hover:bg-white/[0.05]'}`}
                >
                  {tr('Вправо →')}
                </button>
              ) : null}
              <span className="mx-1 h-5 w-px bg-line" />
              <button type="button" title={tr('Удалить (Delete)')} aria-label={tr('Удалить рисунок')} onClick={removeSelected} className="flex size-6 items-center justify-center rounded-[6px] text-mute hover:text-loss">
                <svg viewBox="0 0 20 20" width="15" height="15" aria-hidden="true">
                  <path d="M5 6h10M8 6V4.5h4V6M6.5 6l.7 9.5h5.6l.7-9.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              </button>
            </div>
          ) : null}
          <button
            type="button"
            title={tr('Авто-масштаб цены и к текущему бару')}
            onMouseDown={noFocus}
            onClick={() => {
              seriesRef.current?.priceScale().applyOptions({ autoScale: true })
              const n = st.bars.length
              chartRef.current?.timeScale().setVisibleLogicalRange({ from: n - 120, to: n + 15 })
            }}
            className="absolute right-0 bottom-0 z-10 flex h-[27px] w-[56px] items-center justify-center bg-black text-[11px] text-faint hover:text-fg"
          >
            {tr('Авто')}
          </button>
          {status ? <div className="absolute inset-0 flex items-center justify-center p-6 text-center text-sm text-mute">{status}</div> : null}
          {textEdit ? (
            <input
              autoFocus
              value={textEdit.value}
              onChange={(e) => setTextEdit({ ...textEdit, value: e.target.value })}
              onKeyDown={(e) => {
                if (e.key === 'Enter') finishText(true)
                if (e.key === 'Escape') finishText(false)
              }}
              onBlur={() => finishText(true)}
              placeholder={tr('Текст, Enter — сохранить')}
              className="absolute z-30 h-7 w-56 rounded-[6px] border border-[#2962ff] bg-[#131313] px-2 text-[13px] text-fg outline-none"
              style={{ left: textEdit.x, top: textEdit.y - 20 }}
            />
          ) : null}
        </div>
      </div>
    </div>
  )
}

const ctl = 'h-8 rounded-[8px] border border-control bg-panel px-2 text-xs text-mute [color-scheme:dark] focus:border-accent focus:outline-none'

function IconBtn({ label, onClick, d, accent }: { label: string; onClick: () => void; d: string; accent?: boolean }) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      onMouseDown={noFocus}
      onClick={onClick}
      className={`flex size-8 items-center justify-center rounded-[8px] ${accent ? 'bg-accent text-black hover:bg-accent-hi' : 'border border-control text-mute hover:text-fg'}`}
    >
      <svg viewBox="0 0 20 20" width="16" height="16" aria-hidden="true">
        <path d={d} fill={accent && d.includes('z') ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </button>
  )
}

function ToolBtn({ label, on, onClick, d, disabled, danger }: { label: string; on?: boolean; onClick: () => void; d: string; disabled?: boolean; danger?: boolean }) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      aria-pressed={on}
      disabled={disabled}
      onMouseDown={noFocus}
      onClick={onClick}
      className={`flex size-9 shrink-0 items-center justify-center rounded-[6px] disabled:opacity-30 ${
        on ? 'bg-white/[0.08] text-accent' : `text-mute hover:bg-white/[0.06] ${danger ? 'hover:text-loss' : 'hover:text-fg'}`
      }`}
    >
      <ToolIcon d={d} />
    </button>
  )
}

function ToolIcon({ d }: { d: string }) {
  return (
    <svg viewBox="0 0 28 28" width="28" height="28" aria-hidden="true">
      <path d={d} fill="none" stroke="currentColor" strokeWidth="1.1" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

/** Группа инструментов: кнопка — последний выбранный инструмент группы, стрелка — список группы (как в TradingView). */
function ToolGroup({ group, tool, onPick }: { group: { name: string; items: ToolDef[] }; tool: Tool | null; onPick: (t: Tool) => void }) {
  const [last, setLast] = useState(group.items[0])
  const [open, setOpen] = useState(false)
  const active = group.items.find((t) => t.tool === tool)
  const shown = active ?? last
  const pick = (t: ToolDef) => {
    setLast(t)
    setOpen(false)
    onPick(t.tool)
  }
  return (
    <div className="group/tg relative flex items-center">
      <button
        type="button"
        title={shown.key ? `${shown.label} (${shown.key})` : shown.label}
        aria-label={shown.label}
        aria-pressed={!!active}
        onMouseDown={noFocus}
        onClick={() => pick(shown)}
        className={`flex size-9 shrink-0 items-center justify-center rounded-[6px] ${active ? 'bg-white/[0.08] text-accent' : 'text-mute hover:bg-white/[0.06] hover:text-fg'}`}
      >
        <ToolIcon d={shown.icon} />
      </button>
      {group.items.length > 1 ? (
        <button
          type="button"
          aria-label={tr('{0}: все инструменты', group.name)}
          aria-expanded={open}
          onMouseDown={noFocus}
          onClick={() => setOpen((v) => !v)}
          className={`absolute -right-0.5 grid h-9 w-2.5 place-items-center rounded-[3px] text-faint hover:bg-white/[0.06] hover:text-fg ${open ? 'opacity-100' : 'opacity-0 group-hover/tg:opacity-100'}`}
        >
          <svg viewBox="0 0 4 8" width="4" height="8" aria-hidden="true">
            <path d="M.5.5 3.5 4 .5 7.5" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </button>
      ) : null}
      {open ? (
        <>
          <div className="fixed inset-0 z-30" onMouseDown={() => setOpen(false)} />
          <div role="menu" aria-label={group.name} className="absolute top-0 left-[calc(100%+6px)] z-40 w-64 rounded-[10px] border border-line bg-[#161616] p-1 shadow-[0_12px_32px_rgba(0,0,0,0.5)]">
            <p className="eyebrow px-2.5 pt-1.5 pb-1">{group.name}</p>
            {group.items.map((t) => (
              <button
                key={t.tool}
                type="button"
                role="menuitem"
                onMouseDown={noFocus}
                onClick={() => pick(t)}
                className={`flex h-9 w-full items-center gap-2.5 rounded-[6px] pr-2.5 pl-1 text-left text-[13px] ${tool === t.tool ? 'bg-white/[0.08] text-accent' : 'text-fg hover:bg-white/[0.06]'}`}
              >
                <ToolIcon d={t.icon} />
                <span className="flex-1">{t.label}</span>
                {t.key ? <span className="num text-[11px] text-faint">{t.key}</span> : null}
              </button>
            ))}
          </div>
        </>
      ) : null}
    </div>
  )
}
