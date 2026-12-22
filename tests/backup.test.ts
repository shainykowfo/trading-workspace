import 'fake-indexeddb/auto'
import { strToU8, zipSync } from 'fflate'
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { backupMessage, restoreFromZip, textHash } from '../src/lib/backup'
import { db } from '../src/lib/db'
import type { Trade } from '../src/types'

const path = 'trades/2026/11/20261124-100000-a1b2c3.json'
const text = readFileSync(`fixtures/data/${path}`, 'utf8')
const trade = JSON.parse(text) as Trade

describe('подпись версии', () => {
  it('первый снимок — счётчики', () => {
    expect(backupMessage({}, new Map([[path, { text, rec: trade }]]))).toBe('Снимок журнала: сделок 1, пропусков 0, дней 0')
  })

  it('новая, правка, удаление, без изменений', () => {
    const other = 'trades/2026/11/x.json'
    const prev = { [other]: 'ff' }
    expect(backupMessage(prev, new Map([[path, { text, rec: trade }]]))).toMatch(/^Новая сделка \d\d\.\d\d \d\d:\d\d (Long|Short) /)
    const same = { [path]: textHash(text) }
    expect(backupMessage(same, new Map([[path, { text, rec: trade }]]))).toBe('Скриншоты')
    const edited = { ...trade, notes: 'другое' }
    expect(backupMessage({ [path]: 'x' }, new Map([[path, { text: 'y', rec: edited }]]))).toMatch(/^Правка: сделка/)
    const gone = { ...trade, deletedAt: '2026-12-01T00:00:00Z' }
    expect(backupMessage({ [path]: 'x' }, new Map([[path, { text: 'z', rec: gone }]]))).toMatch(/^Удалена сделка/)
  })
})

describe('откат к версии', () => {
  it('журнал становится ровно как в версии', async () => {
    await db.trades.put({ ...trade, id: '20261201-090000-000000' })
    await db.shots.put({ path: 'shots/2026/12/20261201-090000-000000_aa.webp', recordId: '20261201-090000-000000', blob: new Blob([]) })
    const shot = 'shots/2026/11/20261124-100000-a1b2c3_ff00aa.webp'
    const r = await restoreFromZip(zipSync({ [path]: strToU8(text), [shot]: new Uint8Array([1, 2, 3]), 'README.md': strToU8('x') }))
    expect(r).toEqual({ records: 1, shots: 1 })
    expect((await db.trades.toArray()).map((t) => t.id)).toEqual([trade.id])
    expect((await db.shots.toArray()).map((s) => s.path)).toEqual([shot])
  })

  it('битый файл — ничего не меняет', async () => {
    const before = await db.trades.count()
    await expect(restoreFromZip(zipSync({ [path]: strToU8('{') }))).rejects.toThrow(/битый/)
    expect(await db.trades.count()).toBe(before)
  })
})

describe('приложение на ПК забирает правки телефона', () => {
  it('новая сделка с телефона, правка с телефона, свои правки не затираются', async () => {
    const { importRemote } = await import('../src/lib/backup')
    const { canonical } = await import('../src/lib/files')
    const { recordPath } = await import('../src/lib/ids')
    await db.trades.clear()
    const mine = { ...trade, updatedAt: '2026-12-01T10:00:00.000Z' }
    await db.trades.put(mine)
    const p = recordPath(mine)
    const prev = { [p]: textHash(canonical(mine)) }

    // Телефон: новая сделка.
    const phone = { ...trade, id: '20261205-093000-ffffff', entryAt: '2026-12-05T14:30:00.000Z', updatedAt: '2026-12-05T15:00:00.000Z', deviceId: 'iphone' }
    const p2 = recordPath(phone)
    expect(await importRemote({ ok: true, texts: { [p]: canonical(mine), [p2]: canonical(phone) }, shots: [] }, prev, undefined)).toBe(1)
    expect((await db.trades.get(phone.id))?.deviceId).toBe('iphone')

    // Телефон поправил сделку ПК позже — берём его версию.
    const edited = { ...mine, notes: 'с телефона', updatedAt: '2026-12-06T10:00:00.000Z', deviceId: 'iphone' }
    await importRemote({ ok: true, texts: { [p]: canonical(edited) }, shots: [] }, prev, undefined)
    expect((await db.trades.get(mine.id))?.notes).toBe('с телефона')

    // Старая версия из репо не затирает более новую локальную.
    const local = { ...mine, notes: 'на ПК', updatedAt: '2026-12-07T10:00:00.000Z' }
    await db.trades.put(local)
    const older = { ...edited, notes: 'старое с телефона', updatedAt: '2026-12-06T12:00:00.000Z' }
    expect(await importRemote({ ok: true, texts: { [p]: canonical(older) }, shots: [] }, { [p]: textHash(canonical(edited)) }, undefined)).toBe(0)
    expect((await db.trades.get(mine.id))?.notes).toBe('на ПК')

    // Офлайн — ничего не трогаем.
    expect(await importRemote({ ok: false, texts: { [p2]: 'x' }, shots: [] }, {}, undefined)).toBe(0)
  })
})
