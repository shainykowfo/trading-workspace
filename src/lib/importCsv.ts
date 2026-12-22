// Импорт сделок из CSV брокера. Основной формат — Tradovate «Performance»
// (symbol, qty, buyPrice, sellPrice, pnl, boughtTimestamp, soldTimestamp). Колонки ищутся по имени,
// поэтому похожие выгрузки (TradeSea и др. с Entry/Exit Time, P&L) тоже читаются.
// Строки одной сделки (частичные исполнения: тот же инструмент, сторона и секунда входа) склеиваются.
import { tr } from './i18n'
import type { Side, Trade } from '../types'
import { computeR } from './format'
import { isOutsideWindow } from './time'
import type { TradeInput } from './repo'

/** CSV → строки. Кавычки, "" внутри кавычек, запятая или точка с запятой. */
export function parseCsv(text: string): string[][] {
  const src = text.replace(/^﻿/, '')
  const firstLine = src.split(/\r?\n/, 1)[0] ?? ''
  const sep = (firstLine.match(/;/g)?.length ?? 0) > (firstLine.match(/,/g)?.length ?? 0) ? ';' : ','
  const rows: string[][] = []
  let row: string[] = []
  let cell = ''
  let q = false
  for (let i = 0; i < src.length; i++) {
    const c = src[i]
    if (q) {
      if (c === '"' && src[i + 1] === '"') {
        cell += '"'
        i++
      } else if (c === '"') q = false
      else cell += c
    } else if (c === '"') q = true
    else if (c === sep) {
      row.push(cell)
      cell = ''
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && src[i + 1] === '\n') i++
      row.push(cell)
      if (row.some((x) => x.trim() !== '')) rows.push(row)
      row = []
      cell = ''
    } else cell += c
  }
  row.push(cell)
  if (row.some((x) => x.trim() !== '')) rows.push(row)
  return rows
}

/** «$1,234.50», «$(25.00)», «-25», «1.234,50» → центы; null — не число. */
export function parseMoney(s: string): number | null {
  let t = s.trim().replace(/[$€\s]/g, '')
  if (!t) return null
  let neg = false
  if (/^\(.*\)$/.test(t)) {
    neg = true
    t = t.slice(1, -1)
  }
  if (t.startsWith('-') || t.startsWith('−')) {
    neg = !neg
    t = t.slice(1)
  }
  // 1.234,50 → 1234.50; 1,234.50 → 1234.50
  if (/,\d{1,2}$/.test(t) && !/\.\d{1,2}$/.test(t)) t = t.replace(/\./g, '').replace(',', '.')
  else t = t.replace(/,/g, '')
  const n = Number(t)
  if (!Number.isFinite(n)) return null
  const c = Math.round(n * 100)
  return neg ? -c : c
}

/** Время в поясе tz (как на часах) → мс UTC. */
function zonedToUtcMs(y: number, mo: number, d: number, h: number, mi: number, se: number, tz: string): number {
  const wall = Date.UTC(y, mo - 1, d, h, mi, se)
  if (tz === 'UTC') return wall
  const f = new Intl.DateTimeFormat('en-CA', {
    timeZone: tz,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  })
  const asWall = (ms: number) => {
    const p = Object.fromEntries(f.formatToParts(new Date(ms)).map((x) => [x.type, x.value]))
    return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second)
  }
  let t = wall - (asWall(wall) - wall)
  t = wall - (asWall(t) - t)
  return t
}

/** «12/02/2026 09:35:12», «2026-12-02 09:35», «02.12.2026 15:35:12», с AM/PM → ISO UTC. */
export function parseTimestamp(s: string, tz: string): string | null {
  const t = s.trim()
  if (!t) return null
  if (/[zZ]$|[+-]\d{2}:?\d{2}$/.test(t) && /^\d{4}-/.test(t)) {
    const ms = Date.parse(t)
    return Number.isFinite(ms) ? iso(ms) : null
  }
  let m = t.match(/^(\d{4})-(\d{1,2})-(\d{1,2})[T ](\d{1,2}):(\d{2})(?::(\d{2}))?(?:\.\d+)?\s*(AM|PM)?$/i)
  let y: number, mo: number, d: number, h: number, mi: number, se: number, ap: string | undefined
  if (m) {
    ;[y, mo, d, h, mi, se, ap] = [+m[1], +m[2], +m[3], +m[4], +m[5], +(m[6] ?? 0), m[7]]
  } else {
    m = t.match(/^(\d{1,2})([/.])(\d{1,2})\2(\d{4})[ T,]+(\d{1,2}):(\d{2})(?::(\d{2}))?(?:\.\d+)?\s*(AM|PM)?$/i)
    if (!m) return null
    // «/» — американский месяц/день, «.» — европейский день.месяц.
    ;[mo, d] = m[2] === '/' ? [+m[1], +m[3]] : [+m[3], +m[1]]
    ;[y, h, mi, se, ap] = [+m[4], +m[5], +m[6], +(m[7] ?? 0), m[8]]
  }
  if (ap) {
    const pm = ap.toUpperCase() === 'PM'
    if (h === 12) h = pm ? 12 : 0
    else if (pm) h += 12
  }
  if (mo < 1 || mo > 12 || d < 1 || d > 31 || h > 23 || mi > 59) return null
  return iso(zonedToUtcMs(y, mo, d, h, mi, se, tz))
}

const iso = (ms: number) => new Date(ms).toISOString().replace(/\.\d{3}Z$/, 'Z')

const norm = (h: string) => h.toLowerCase().replace(/[^a-z0-9&]/g, '')

const COLS = {
  symbol: ['symbol', 'contract', 'instrument', 'product'],
  qty: ['qty', 'quantity', 'size', 'contracts', 'filledqty'],
  pnl: ['pnl', 'p&l', 'profit', 'netpnl', 'realizedpnl', 'grosspnl', 'netprofit', 'profitloss'],
  bought: ['boughttimestamp', 'buytime', 'boughttime'],
  sold: ['soldtimestamp', 'selltime', 'soldtime'],
  entry: ['entrytime', 'opentime', 'entrytimestamp', 'opened', 'entrydate'],
  exit: ['exittime', 'closetime', 'exittimestamp', 'closed', 'exitdate'],
  side: ['side', 'direction', 'type', 'buysell', 'b/s'],
  fees: ['fees', 'commission', 'commissions', 'fee'],
} as const

type ColKey = keyof typeof COLS

function findCols(header: string[]): Partial<Record<ColKey, number>> {
  const h = header.map(norm)
  const out: Partial<Record<ColKey, number>> = {}
  for (const k of Object.keys(COLS) as ColKey[]) {
    const i = h.findIndex((x) => (COLS[k] as readonly string[]).map(norm).includes(x))
    if (i >= 0) out[k] = i
  }
  return out
}

export interface ImportOptions {
  /** Пояс времени в файле: America/New_York, Europe/Berlin, UTC… */
  tz: string
  /** Комиссия за контракт (round turn), центы — вычитается из P&L. */
  feeCentsPerContract: number
  riskCents: number | null
  window: { start: string; end: string }
  accountId: string | null
}

export interface ParsedTrade {
  symbol: string
  side: Side
  qty: number
  entryAt: string
  exitAt: string
  pnlCents: number
}

export interface ImportResult {
  trades: ParsedTrade[]
  /** Номера строк файла (с 2), которые не прочитались, и почему. */
  errors: { line: number; reason: string }[]
  /** Чего не хватает в шапке — файл не тот. */
  missing: string[]
}

/** Сокращает контракт до корня: «MNQZ6», «MNQ 12-26», «NQZ2026» → MNQ / NQ. */
export function rootSymbol(s: string): string {
  const t = s.trim().toUpperCase().split(/[\s.:]/)[0]
  const m = t.match(/^([A-Z0-9]{1,4}?)([FGHJKMNQUVXZ]\d{1,4})$/)
  return m ? m[1] : t
}

export function readTrades(text: string, tz: string): ImportResult {
  const rows = parseCsv(text)
  if (rows.length < 2) return { trades: [], errors: [], missing: [tr('строки сделок')] }
  const c = findCols(rows[0])
  const hasBS = c.bought !== undefined && c.sold !== undefined
  const hasEE = c.entry !== undefined && c.exit !== undefined
  const missing: string[] = []
  if (c.symbol === undefined) missing.push('symbol')
  if (c.pnl === undefined) missing.push('pnl')
  if (!hasBS && !hasEE) missing.push(tr('boughtTimestamp/soldTimestamp или Entry/Exit Time'))
  if (missing.length) return { trades: [], errors: [], missing }

  const errors: ImportResult['errors'] = []
  const parsed: ParsedTrade[] = []
  rows.slice(1).forEach((r, i) => {
    const line = i + 2
    const get = (k: ColKey) => (c[k] === undefined ? '' : (r[c[k]!] ?? '').trim())
    const symbol = rootSymbol(get('symbol'))
    let pnl = parseMoney(get('pnl'))
    const fee = c.fees !== undefined ? parseMoney(get('fees')) : null
    if (pnl !== null && fee !== null && c.pnl !== undefined && !/net/i.test(rows[0][c.pnl])) pnl -= Math.abs(fee)
    const qtyRaw = Math.abs(Number(get('qty').replace(',', '.')))
    const qty = Number.isFinite(qtyRaw) && qtyRaw > 0 ? qtyRaw : 1
    let entryAt: string | null
    let exitAt: string | null
    let side: Side | null
    if (hasBS) {
      const b = parseTimestamp(get('bought'), tz)
      const s = parseTimestamp(get('sold'), tz)
      if (!b || !s) {
        errors.push({ line, reason: tr('время не прочиталось') })
        return
      }
      side = b <= s ? 'long' : 'short'
      entryAt = side === 'long' ? b : s
      exitAt = side === 'long' ? s : b
    } else {
      entryAt = parseTimestamp(get('entry'), tz)
      exitAt = parseTimestamp(get('exit'), tz)
      const sd = get('side').toLowerCase()
      side = /^(long|buy|b|bot|bought)$/.test(sd) ? 'long' : /^(short|sell|s|sld|sold)$/.test(sd) ? 'short' : null
      if (!entryAt || !exitAt) {
        errors.push({ line, reason: tr('время не прочиталось') })
        return
      }
      if (!side) {
        errors.push({ line, reason: tr('не понятна сторона (long/short)') })
        return
      }
    }
    if (!symbol) {
      errors.push({ line, reason: tr('нет инструмента') })
      return
    }
    if (pnl === null) {
      errors.push({ line, reason: tr('P&L не число') })
      return
    }
    parsed.push({ symbol, side, qty, entryAt, exitAt, pnlCents: pnl })
  })

  // Частичные исполнения одной сделки: тот же инструмент, сторона и секунда входа.
  const merged = new Map<string, ParsedTrade>()
  for (const p of parsed) {
    const key = `${p.symbol}|${p.side}|${p.entryAt}`
    const m = merged.get(key)
    if (!m) merged.set(key, { ...p })
    else {
      m.qty += p.qty
      m.pnlCents += p.pnlCents
      if (p.exitAt > m.exitAt) m.exitAt = p.exitAt
    }
  }
  const trades = [...merged.values()].sort((a, b) => a.entryAt.localeCompare(b.entryAt))
  return { trades, errors, missing: [] }
}

/** Та же сделка уже в журнале: инструмент, сторона и вход с точностью до минуты. */
export function isDuplicate(p: ParsedTrade, existing: Pick<Trade, 'symbol' | 'side' | 'entryAt' | 'deletedAt'>[]): boolean {
  const k = p.entryAt.slice(0, 16)
  return existing.some((t) => !t.deletedAt && t.side === p.side && rootSymbol(t.symbol) === p.symbol && t.entryAt.slice(0, 16) === k)
}

export function toTradeInput(p: ParsedTrade, o: ImportOptions): TradeInput {
  const pnlCents = p.pnlCents - Math.round(o.feeCentsPerContract * p.qty)
  return {
    symbol: p.symbol,
    side: p.side,
    entryAt: p.entryAt,
    exitAt: p.exitAt,
    outcome: pnlCents > 0 ? 'win' : pnlCents < 0 ? 'loss' : 'be',
    pnlCents,
    riskCents: o.riskCents,
    r: computeR(pnlCents, o.riskCents),
    rManual: false,
    grade: null,
    emotion: null,
    acceptedLoss: null,
    followedRules: true,
    violations: [],
    outsideWindow: isOutsideWindow(p.entryAt, o.window),
    setup: [],
    mistakes: [],
    notes: tr('Импорт CSV · {0} {1}', p.qty, p.qty === 1 ? tr('контракт') : tr('контр.')),
    reflection: {},
    toReview: false,
    archived: false,
    accountId: o.accountId,
  }
}
