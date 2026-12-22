import type { JournalRecord } from '../types'
import { nyParts } from './time'

const ID_RE = /^(\d{4})(\d{2})(\d{2})-(\d{6})-([0-9a-f]{6})$/

/** 6 hex-символов. getRandomValues работает и без HTTPS (телефон по локальной сети). */
export function randomHex(bytes = 3): string {
  const a = new Uint8Array(bytes)
  crypto.getRandomValues(a)
  return Array.from(a, (b) => b.toString(16).padStart(2, '0')).join('')
}

/** id из момента по NY при создании записи. Потом не меняется, даже если время сделки поправили. */
export function newId(atIso: string): string {
  const p = nyParts(atIso)
  return `${p.date.replaceAll('-', '')}-${p.hms}-${randomHex()}`
}

export function isValidId(id: string): boolean {
  return ID_RE.test(id)
}

function yearMonth(id: string): string {
  const m = ID_RE.exec(id)
  if (!m) throw new Error(`Bad id: ${id}`)
  return `${m[1]}/${m[2]}`
}

/** Путь файла в data-репо. Зависит только от id. */
export function recordPath(rec: Pick<JournalRecord, 'id' | 'kind'>): string {
  const dir = rec.kind === 'trade' ? 'trades' : 'missed'
  return `${dir}/${yearMonth(rec.id)}/${rec.id}.json`
}

export function shotPath(tradeId: string, shotId: string, ext: 'webp' | 'jpg' = 'webp'): string {
  return `shots/${yearMonth(tradeId)}/${tradeId}_${shotId}.${ext}`
}
