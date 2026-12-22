// ZIP-экспорт: вся база в той же раскладке, что и data-репо (можно открыть без приложения).
import { zipSync } from 'fflate'
import { db } from './db'
import { localTextFiles } from './files'

export async function buildZip(): Promise<Blob> {
  const enc = new TextEncoder()
  const files: Record<string, Uint8Array> = {}
  for (const [path, { text }] of await localTextFiles()) files[path] = enc.encode(text)
  for (const r of await db.reviews.toArray()) files[`reviews/${r.tradeId}.md`] = enc.encode(r.markdown)
  // Скриншоты уже сжаты (WebP) — без повторного сжатия.
  const shots: Record<string, [Uint8Array, { level: 0 }]> = {}
  for (const s of await db.shots.toArray()) shots[s.path] = [new Uint8Array(await s.blob.arrayBuffer()), { level: 0 }]
  const zip = zipSync({ ...files, ...shots }, { level: 6 })
  return new Blob([zip as BlobPart], { type: 'application/zip' })
}

/** Скачать ZIP. В приложении (Tauri) WebView2 теряет blob-загрузки, поэтому байты уходят
 *  в Rust-команду save_zip: она пишет файл в «Документы/Trading Journal backups» и показывает
 *  его в Проводнике. Возвращает путь сохранённого файла (в браузере — null). */
export async function downloadZip(): Promise<string | null> {
  const blob = await buildZip()
  const name = `nym-journal-${new Date().toISOString().slice(0, 10)}.zip`
  if (typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window) {
    const { invoke } = await import('@tauri-apps/api/core')
    const bytes = new Uint8Array(await blob.arrayBuffer())
    return await invoke<string>('save_zip', bytes, { headers: { 'x-file-name': name } })
  }
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
  return null
}
