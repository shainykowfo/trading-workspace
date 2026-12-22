import Dexie, { type EntityTable } from 'dexie'
import type { DayNote, Missed, Review, Trade } from '../types'
import { randomHex } from './ids'

interface Meta {
  key: string
  value: unknown
}

/** Сжатый скриншот. Ключ — путь в data-репо. */
export interface ShotBlob {
  path: string
  recordId: string
  blob: Blob
}

// Интерфейс работает только с этой базой; синк (этап 3) читает и пишет её же.
export class JournalDB extends Dexie {
  trades!: EntityTable<Trade, 'id'>
  missed!: EntityTable<Missed, 'id'>
  meta!: EntityTable<Meta, 'key'>
  shots!: EntityTable<ShotBlob, 'path'>
  days!: EntityTable<DayNote, 'id'>
  reviews!: EntityTable<Review, 'tradeId'>

  constructor() {
    super('nym-journal')
    this.version(1).stores({
      trades: 'id, entryAt, exitAt, updatedAt',
      missed: 'id, at, updatedAt',
      meta: 'key',
    })
    this.version(2).stores({ shots: 'path, recordId' })
    this.version(3).stores({ days: 'id, updatedAt', reviews: 'tradeId' })
  }
}

export const db = new JournalDB()

let deviceIdCache: string | null = null

export async function getDeviceId(): Promise<string> {
  if (deviceIdCache) return deviceIdCache
  const row = await db.meta.get('deviceId')
  if (typeof row?.value === 'string') return (deviceIdCache = row.value)
  const id = `dev-${randomHex(4)}`
  await db.meta.put({ key: 'deviceId', value: id })
  return (deviceIdCache = id)
}

/** Только для тестов: «другое устройство» в том же процессе. */
export function resetDeviceIdCache() {
  deviceIdCache = null
}
