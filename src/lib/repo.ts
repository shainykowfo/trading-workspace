// Все записи в базу — только через эти функции: они ведут rev, updatedAt, deviceId и tombstone.
import type { Missed, Shot, ShotKind, Trade } from '../types'
import { db, getDeviceId } from './db'
import { getCurrentJournal } from './workspace'
import { newId, randomHex, shotPath } from './ids'
import type { Compressed } from './images'
import { nowIso } from './time'

export type TradeInput = Omit<Trade, 'id' | 'schema' | 'createdAt' | 'updatedAt' | 'rev' | 'deviceId' | 'deletedAt' | 'kind' | 'shots'>
export type MissedInput = Omit<Missed, 'id' | 'schema' | 'createdAt' | 'updatedAt' | 'rev' | 'deviceId' | 'deletedAt' | 'kind' | 'shots'>

/** Скриншот в форме: уже сохранённый (path) или новый (сжатый blob). */
export interface DraftShot {
  id: string
  kind: ShotKind
  path?: string
  w?: number
  h?: number
  fresh?: Compressed
}

export function draftsFromShots(shots: Shot[]): DraftShot[] {
  return shots.map((s) => ({ id: s.id, kind: s.kind, path: s.path, w: s.w, h: s.h }))
}

export function newShotId(): string {
  return randomHex()
}

async function persistShots(recordId: string, drafts: DraftShot[], previous: Shot[]): Promise<Shot[]> {
  const shots: Shot[] = []
  for (const d of drafts) {
    if (d.fresh) {
      const path = shotPath(recordId, d.id, d.fresh.ext)
      await db.shots.put({ path, recordId, blob: d.fresh.blob })
      shots.push({ id: d.id, kind: d.kind, path, w: d.fresh.w, h: d.fresh.h })
    } else if (d.path) {
      shots.push({ id: d.id, kind: d.kind, path: d.path, w: d.w, h: d.h })
    }
  }
  const kept = new Set(shots.map((s) => s.path))
  const removed = previous.filter((s) => !kept.has(s.path)).map((s) => s.path)
  if (removed.length) await db.shots.bulkDelete(removed)
  return shots
}

export async function saveTrade(input: TradeInput, drafts: DraftShot[], existingId?: string): Promise<string> {
  const deviceId = await getDeviceId()
  const now = nowIso()
  return db.transaction('rw', db.trades, db.shots, async () => {
    const prev = existingId ? await db.trades.get(existingId) : undefined
    const id = prev?.id ?? newId(input.entryAt)
    const shots = await persistShots(id, drafts, prev?.shots ?? [])
    const trade: Trade = {
      ...input,
      journalId: input.journalId ?? prev?.journalId ?? getCurrentJournal(),
      id,
      schema: 1,
      kind: 'trade',
      createdAt: prev?.createdAt ?? now,
      updatedAt: now,
      rev: (prev?.rev ?? 0) + 1,
      deviceId,
      deletedAt: null,
      shots,
    }
    await db.trades.put(trade)
    return id
  })
}

export async function saveMissed(input: MissedInput, drafts: DraftShot[], existingId?: string): Promise<string> {
  const deviceId = await getDeviceId()
  const now = nowIso()
  return db.transaction('rw', db.missed, db.shots, async () => {
    const prev = existingId ? await db.missed.get(existingId) : undefined
    const id = prev?.id ?? newId(input.at)
    const shots = await persistShots(id, drafts, prev?.shots ?? [])
    await db.missed.put({
      ...input,
      journalId: input.journalId ?? prev?.journalId ?? getCurrentJournal(),
      id,
      schema: 1,
      kind: 'missed',
      createdAt: prev?.createdAt ?? now,
      updatedAt: now,
      rev: (prev?.rev ?? 0) + 1,
      deviceId,
      deletedAt: null,
      shots,
    })
    return id
  })
}

/** Точечная правка сделки (архив, «на разбор», удаление) с ростом rev. */
export async function patchTrade(id: string, patch: Partial<Pick<Trade, 'archived' | 'toReview' | 'deletedAt'>>): Promise<void> {
  const deviceId = await getDeviceId()
  await db.transaction('rw', db.trades, async () => {
    const t = await db.trades.get(id)
    if (!t) return
    await db.trades.put({ ...t, ...patch, rev: t.rev + 1, updatedAt: nowIso(), deviceId })
  })
}

export async function deleteMissed(id: string): Promise<void> {
  const deviceId = await getDeviceId()
  await db.transaction('rw', db.missed, async () => {
    const m = await db.missed.get(id)
    if (!m) return
    const now = nowIso()
    await db.missed.put({ ...m, deletedAt: now, rev: m.rev + 1, updatedAt: now, deviceId })
  })
}
