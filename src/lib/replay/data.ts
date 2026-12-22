// Где лежат бары: помесячные файлы из scripts/replay-convert.py в
// «Документы/Trading Journal Data/replay/NQ/». В приложении — через asset-протокол Tauri,
// в dev-сервере Vite — через /replay-data/ (см. vite.config.ts). Весь файл в память не грузим.
import { parseMonth, type Series } from './bars'

export interface MonthInfo {
  m: string
  from: number
  to: number
  n: number
}
export interface DataIndex {
  symbol: string
  tick: number
  months: MonthInfo[]
}

export const isTauri = () => typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window

let basePromise: Promise<string> | null = null

async function base(symbol: string): Promise<string> {
  if (!basePromise)
    basePromise = (async () => {
      if (!isTauri()) return '/replay-data/'
      const { documentDir, join } = await import('@tauri-apps/api/path')
      return join(await documentDir(), 'Trading Journal Data', 'replay')
    })()
  const b = await basePromise
  if (!isTauri()) return `${b}${symbol}/`
  return b
}

async function url(symbol: string, file: string): Promise<string> {
  const b = await base(symbol)
  if (!isTauri()) return b + file
  const { convertFileSrc } = await import('@tauri-apps/api/core')
  const { join } = await import('@tauri-apps/api/path')
  return convertFileSrc(await join(b, symbol, file))
}

const indexCache = new Map<string, Promise<DataIndex>>()
export function loadIndex(symbol = 'NQ'): Promise<DataIndex> {
  let p = indexCache.get(symbol)
  if (!p) {
    p = (async () => {
      const r = await fetch(await url(symbol, 'index.json'))
      if (!r.ok) throw new Error(`index.json: ${r.status}`)
      return (await r.json()) as DataIndex
    })()
    p.catch(() => indexCache.delete(symbol))
    indexCache.set(symbol, p)
  }
  return p
}

const monthCache = new Map<string, Promise<Series>>()
export function loadMonth(symbol: string, m: string): Promise<Series> {
  const key = `${symbol}/${m}`
  let p = monthCache.get(key)
  if (!p) {
    p = (async () => {
      const r = await fetch(await url(symbol, `${m}.bin`))
      if (!r.ok) throw new Error(`${m}.bin: ${r.status}`)
      return parseMonth(await r.arrayBuffer())
    })()
    p.catch(() => monthCache.delete(key))
    monthCache.set(key, p)
  }
  return p
}
