import 'fake-indexeddb/auto'
import { strToU8, zipSync } from 'fflate'
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { db } from '../src/lib/db'
import { importZip } from '../src/lib/importZip'

const path = 'trades/2026/11/20261124-100000-a1b2c3.json'
const text = readFileSync(`fixtures/data/${path}`, 'utf8')
const shot = 'shots/2026/11/20261124-100000-a1b2c3_ff00aa.webp'

describe('загрузка ZIP', () => {
  it('добавляет записи и скрины, повтор ничего не меняет', async () => {
    const zip = zipSync({ [path]: strToU8(text), [shot]: new Uint8Array([1, 2, 3]) })
    expect(await importZip(zip)).toEqual({ records: 1, shots: 1, skipped: 0 })
    expect((await db.shots.get(shot))?.recordId).toBe('20261124-100000-a1b2c3')
    expect(await importZip(zip)).toEqual({ records: 0, shots: 0, skipped: 1 })
    expect(await db.trades.count()).toBe(1)
  })

  it('более старая запись из файла не затирает новую', async () => {
    const old = { ...JSON.parse(text), updatedAt: '2020-01-01T00:00:00Z', notes: 'старое' }
    await importZip(zipSync({ [path]: strToU8(JSON.stringify(old)) }))
    expect((await db.trades.get(old.id))?.notes).not.toBe('старое')
  })
})
