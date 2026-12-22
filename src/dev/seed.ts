// Только для разработки: кладёт тестовые сделки из fixtures/data в пустую базу.
// В production-сборку не попадает (подключается через import.meta.env.DEV).
import { db } from '../lib/db'
import type { JournalRecord, Missed, Trade } from '../types'

const files = import.meta.glob<JournalRecord>('../../fixtures/data/**/*.json', { eager: true, import: 'default' })

export async function seedIfEmpty(): Promise<void> {
  if ((await db.trades.count()) + (await db.missed.count()) > 0) return
  const recs = Object.values(files)
  await db.transaction('rw', db.trades, db.missed, async () => {
    await db.trades.bulkPut(recs.filter((r): r is Trade => r.kind === 'trade'))
    await db.missed.bulkPut(recs.filter((r): r is Missed => r.kind === 'missed'))
  })
}
