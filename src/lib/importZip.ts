// Загрузка ZIP в раскладке data-репо (тот же формат, что отдаёт «Скачать ZIP»).
// Запись добавляется, если её нет или в файле она новее; ничего не удаляется.
import { unzipSync } from 'fflate'
import type { DayNote, Missed, Trade } from '../types'
import { db } from './db'
import { kindOf, parseRecord } from './files'
import { normalizeWorkspace, WORKSPACE_KEY, type WorkspacePages } from './workspace'

export interface ZipResult {
  records: number
  shots: number
  skipped: number
}

export async function importZip(data: Uint8Array): Promise<ZipResult> {
  const files = unzipSync(data)
  const dec = new TextDecoder()
  const res: ZipResult = { records: 0, shots: 0, skipped: 0 }
  await db.transaction('rw', db.trades, db.missed, db.days, db.shots, db.meta, async () => {
    for (const [path, bytes] of Object.entries(files)) {
      const kind = kindOf(path)
      if (kind === 'shot') {
        if (await db.shots.get(path)) continue
        const recordId = path.slice(path.lastIndexOf('/') + 1).split('_')[0]
        const type = path.endsWith('.webp') ? 'image/webp' : 'image/jpeg'
        await db.shots.put({ path, recordId, blob: new Blob([bytes as BlobPart], { type }) })
        res.shots++
      } else if (kind === 'workspace') {
        const w = parseRecord(path, dec.decode(bytes)) as WorkspacePages | null
        const prev = normalizeWorkspace((await db.meta.get(WORKSPACE_KEY))?.value)
        if (!w || (prev && prev.updatedAt >= w.updatedAt)) res.skipped++
        else {
          await db.meta.put({ key: WORKSPACE_KEY, value: w })
          res.records++
        }
      } else if (kind === 'trade' || kind === 'missed' || kind === 'day') {
        const rec = parseRecord(path, dec.decode(bytes)) as Trade | Missed | DayNote | null
        if (!rec) {
          res.skipped++
          continue
        }
        const table = kind === 'trade' ? db.trades : kind === 'missed' ? db.missed : db.days
        const prev = await (table as typeof db.trades).get((rec as Trade).id)
        if (prev && prev.updatedAt >= rec.updatedAt) {
          res.skipped++
          continue
        }
        await (table as typeof db.trades).put(rec as Trade)
        res.records++
      }
    }
  })
  return res
}
