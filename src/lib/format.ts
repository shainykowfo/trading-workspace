const usdFmt = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' })

/** −$550.00 / +$500.00 (sign — показывать плюс). Минус — типографский. */
export function usd(cents: number, sign = false): string {
  const s = usdFmt.format(Math.abs(cents) / 100)
  if (cents < 0) return `−${s}`
  return sign && cents > 0 ? `+${s}` : s
}

/** Коротко для клеток календаря: +$750, −$1.2k. */
export function usdShort(cents: number): string {
  const v = Math.abs(cents) / 100
  const s = v >= 1000 ? `$${(v / 1000).toFixed(v >= 10_000 ? 0 : 1).replace(/\.0$/, '')}k` : `$${Math.round(v)}`
  return cents < 0 ? `−${s}` : cents > 0 ? `+${s}` : s
}

export const pct = (x: number | null) => (x === null ? '—' : `${Math.round(x * 100)}%`)

/** Класс цвета для P&L. */
export const tone = (c: number) => (c > 0 ? 'text-gain' : c < 0 ? 'text-loss' : 'text-mute')

export function plural(n: number, one: string, few: string, many: string): string {
  const m10 = n % 10
  const m100 = n % 100
  if (m10 === 1 && m100 !== 11) return one
  if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return few
  return many
}

export function fmtR(r: number | null): string {
  if (r === null) return '— R'
  const s = Math.abs(r).toFixed(1)
  return `${r < 0 ? '−' : r > 0 ? '+' : ''}${s} R`
}

/** «550», «-550.5», «1,234.56», «−550», «$550» → центы. Пусто или мусор → null. */
export function parseUsd(input: string): number | null {
  const s = input.trim().replace(/[$\s,]/g, '').replace('−', '-')
  if (!/^-?\d+(\.\d{1,2})?$/.test(s)) return null
  return Math.round(parseFloat(s) * 100)
}

/** R = P&L / риск, 2 знака. Нет риска → null (пустой R ≠ 0). */
export function computeR(pnlCents: number, riskCents: number | null): number | null {
  if (!riskCents || riskCents <= 0) return null
  return Math.round((pnlCents / riskCents) * 100) / 100
}

export function centsToInput(cents: number | null): string {
  if (cents === null) return ''
  const v = Math.abs(cents) / 100
  return Number.isInteger(v) ? String(v) : v.toFixed(2)
}
