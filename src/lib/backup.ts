import { tr } from './i18n'
// Автобэкап в приватный GitHub-репо (только приложение на Windows, Tauri).
// Снимок базы в раскладке data-репо → Rust пишет его в локальный клон → commit → push.
// Каждое изменение — версия; «История» откатывает журнал к любой из них.
import { unzipSync } from 'fflate'
import { useEffect, useRef } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import type { DayNote, Missed, SyncedSettings, Trade } from '../types'
import { db, type ShotBlob } from './db'
import { kindOf, localTextFiles, parseRecord, type TextRec } from './files'
import { mergeIn, saveConflicts, type Conflict, type Versioned } from './sync'
import { normalizeWorkspace, WORKSPACE_KEY } from './workspace'
import { fmtR } from './format'
import { nyParts } from './time'

export interface BackupState {
  lastAt: string | null
  lastCommit: string | null
  pushed: boolean
  error: string | null
}

export interface BackupCommit {
  hash: string
  at: string
  message: string
}

export const BACKUP_STATE = 'backup.state'
/** Путь → хеш текста на момент прошлого бэкапа: из разницы строится подпись версии. */
const MANIFEST = 'backup.manifest'
/** Пауза после правки: серия правок — одна версия. */
export const BACKUP_DELAY_MS = 60_000

export const isApp = () => typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window

async function invoke<T>(cmd: string, args?: unknown, headers?: Record<string, string>): Promise<T> {
  const { invoke } = await import('@tauri-apps/api/core')
  return invoke<T>(cmd, args as never, headers ? { headers } : undefined)
}

/** FNV-1a: хватает, чтобы заметить, что файл изменился. */
export function textHash(s: string): string {
  let h = 0x811c9dc5
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i)
    h = Math.imul(h, 0x01000193)
  }
  return (h >>> 0).toString(16)
}

type Rec = TextRec

const ddmm = (date: string) => `${date.slice(8, 10)}.${date.slice(5, 7)}`

function describe(rec: Rec): string {
  if ('kind' in rec && rec.kind === 'trade') {
    const p = nyParts(rec.entryAt)
    return tr('сделка {0} {1} {2} {3}', ddmm(p.date), p.time, rec.side === 'long' ? 'Long' : 'Short', fmtR(rec.r).replace(' ', ''))
  }
  if ('kind' in rec && rec.kind === 'missed') {
    const p = nyParts(rec.at)
    return tr('пропуск {0} {1}', ddmm(p.date), p.time)
  }
  if ('kind' in rec && rec.kind === 'day') return tr('день {0}', ddmm(rec.date))
  if ('setup' in rec) return tr('страницы Setup / Risk')
  return tr('настройки')
}

/** Подпись версии: что изменилось с прошлого бэкапа, по-человечески. */
export function backupMessage(prev: Record<string, string>, files: Map<string, { text: string; rec: Rec }>): string {
  if (!Object.keys(prev).length) {
    const n = (k: string) => [...files.keys()].filter((p) => kindOf(p) === k).length
    return tr('Снимок журнала: сделок {0}, пропусков {1}, дней {2}', n('trade'), n('missed'), n('day'))
  }
  const items: string[] = []
  for (const [path, { text, rec }] of files) {
    const was = prev[path]
    if (was === textHash(text)) continue
    const what = describe(rec)
    const gone = 'deletedAt' in rec && rec.deletedAt
    items.push(!was ? ('kind' in rec ? tr('новая {0}', what) : what) : gone ? tr('удалена {0}', what) : tr('правка: {0}', what))
  }
  for (const path of Object.keys(prev)) if (!files.has(path)) items.push(tr('убран файл {0}', path))
  if (!items.length) return tr('Скриншоты')
  const head = items.slice(0, 3).join('; ')
  const rest = items.length > 3 ? tr(' и ещё {0}', items.length - 3) : ''
  return head[0].toUpperCase() + head.slice(1) + rest
}

let running: Promise<BackupState> | null = null

/** Бэкап сейчас. Параллельные вызовы ждут текущий и запускают ещё один (последние правки не теряются). */
export function runBackup(message?: string): Promise<BackupState> {
  const next = (running ?? Promise.resolve(null)).catch(() => null).then(() => doBackup(message))
  running = next
  return next
}

/** Скрины в репо на момент прошлого снимка: новый скрин в репо, которого тут нет, пришёл с телефона. */
const SHOTS = 'backup.shots'

interface PullResult {
  ok: boolean
  texts: Record<string, string>
  shots: string[]
}

/**
 * Правки с других устройств: телефон пишет в тот же репо через API. Всё, что в репо
 * изменилось с прошлого снимка, — в базу по LWW (как синк на телефоне), иначе снимок это сотрёт.
 */
export async function importRemote(r: PullResult, prev: Record<string, string>, knownShots: string[] | undefined): Promise<number> {
  if (!r.ok) return 0
  const local = await localTextFiles()
  const conflicts: Conflict[] = []
  let n = 0
  for (const [path, text] of Object.entries(r.texts)) {
    if (!['trade', 'missed', 'day', 'settings'].includes(kindOf(path)) || prev[path] === textHash(text)) continue
    const mine = local.get(path)
    if (mine?.text === text) continue
    const rec = parseRecord(path, text)
    if (!rec) continue
    const localDirty = mine ? prev[path] !== textHash(mine.text) : false
    if (await mergeIn(path, rec as Trade | Missed | DayNote | SyncedSettings, mine?.rec as Versioned | undefined, localDirty, conflicts)) n++
  }
  if (knownShots) {
    const seen = new Set(knownShots)
    for (const path of r.shots) {
      if (seen.has(path) || (await db.shots.get(path))) continue
      const bytes = await invoke<ArrayBuffer>('backup_read_shot', { path })
      const recordId = path.slice(path.lastIndexOf('/') + 1).split('_')[0]
      await db.shots.put({ path, recordId, blob: new Blob([bytes], { type: path.endsWith('.webp') ? 'image/webp' : 'image/jpeg' }) })
      n++
    }
  }
  await saveConflicts(conflicts)
  return n
}

async function doBackup(message?: string): Promise<BackupState> {
  const prevState = await getBackupState()
  try {
    const prev = ((await db.meta.get(MANIFEST))?.value as Record<string, string> | undefined) ?? {}
    const known = (await db.meta.get(SHOTS))?.value as string[] | undefined
    await importRemote(await invoke<PullResult>('backup_pull'), prev, known)
    const files = await localTextFiles()
    const have = new Set(await invoke<string[]>('backup_list_shots'))
    const shots = await db.shots.toArray()
    for (const s of shots) {
      if (have.has(s.path)) continue
      await invoke('backup_put', new Uint8Array(await s.blob.arrayBuffer()), { 'x-path': s.path })
    }
    const texts = Object.fromEntries([...files].map(([p, f]) => [p, f.text]))
    const res = await invoke<{ commit: string | null; pushed: boolean; error: string | null }>('backup_apply', {
      plan: { texts, keepShots: shots.map((s) => s.path), message: message ?? backupMessage(prev, files) },
    })
    await db.meta.put({ key: MANIFEST, value: Object.fromEntries([...files].map(([p, f]) => [p, textHash(f.text)])) })
    await db.meta.put({ key: SHOTS, value: shots.map((s) => s.path) })
    const state: BackupState = { lastAt: new Date().toISOString(), lastCommit: res.commit ?? prevState.lastCommit, pushed: res.pushed, error: res.error }
    await db.meta.put({ key: BACKUP_STATE, value: state })
    return state
  } catch (e) {
    const state: BackupState = { ...prevState, error: e instanceof Error ? e.message : String(e) }
    await db.meta.put({ key: BACKUP_STATE, value: state })
    return state
  }
}

export async function getBackupState(): Promise<BackupState> {
  const v = (await db.meta.get(BACKUP_STATE))?.value as BackupState | undefined
  return v ?? { lastAt: null, lastCommit: null, pushed: false, error: null }
}

export const backupLog = () => invoke<BackupCommit[]>('backup_log')

/** Заменить сделки, пропуски, дни и скрины содержимым версии. Настройки и разборы не трогает. */
export async function restoreFromZip(data: Uint8Array): Promise<{ records: number; shots: number }> {
  const files = unzipSync(data)
  const dec = new TextDecoder()
  const trades: Trade[] = []
  const missed: Missed[] = []
  const days: DayNote[] = []
  const shots: ShotBlob[] = []
  let workspace: unknown = null
  for (const [path, bytes] of Object.entries(files)) {
    const kind = kindOf(path)
    if (kind === 'workspace') {
      workspace = normalizeWorkspace(JSON.parse(dec.decode(bytes)))
    } else if (kind === 'shot') {
      const recordId = path.slice(path.lastIndexOf('/') + 1).split('_')[0]
      shots.push({ path, recordId, blob: new Blob([bytes as BlobPart], { type: path.endsWith('.webp') ? 'image/webp' : 'image/jpeg' }) })
    } else if (kind === 'trade' || kind === 'missed' || kind === 'day') {
      const rec = parseRecord(path, dec.decode(bytes))
      if (!rec) throw new Error(tr('В версии битый файл: {0}', path))
      if (kind === 'trade') trades.push(rec as Trade)
      else if (kind === 'missed') missed.push(rec as Missed)
      else days.push(rec as DayNote)
    }
  }
  await db.transaction('rw', db.trades, db.missed, db.days, db.shots, db.meta, async () => {
    await Promise.all([db.trades.clear(), db.missed.clear(), db.days.clear(), db.shots.clear()])
    if (workspace) await db.meta.put({ key: WORKSPACE_KEY, value: workspace })
    await Promise.all([db.trades.bulkPut(trades), db.missed.bulkPut(missed), db.days.bulkPut(days), db.shots.bulkPut(shots)])
  })
  return { records: trades.length + missed.length + days.length, shots: shots.length }
}

/** Откат: текущее состояние — отдельной версией, затем журнал = выбранная версия, и это тоже версия. */
export async function restoreVersion(c: BackupCommit, label: string): Promise<{ records: number; shots: number }> {
  const saved = await runBackup(tr('Перед откатом к версии {0}', label))
  if (saved.error) throw new Error(tr('Текущее состояние не сохранилось: {0}', saved.error))
  const buf = await invoke<ArrayBuffer>('backup_snapshot', { hash: c.hash })
  const res = await restoreFromZip(new Uint8Array(buf))
  await runBackup(tr('Откат к версии {0} ({1})', label, c.hash.slice(0, 7)))
  return res
}

/** Автобэкап: при запуске и через минуту после последней правки. */
export function useAutoBackup() {
  const sig = useLiveQuery(async () => {
    if (!isApp()) return null
    const [t, m, d] = await Promise.all([
      db.trades.orderBy('updatedAt').last(),
      db.missed.orderBy('updatedAt').last(),
      db.days.orderBy('updatedAt').last(),
    ])
    const counts = await Promise.all([db.trades.count(), db.missed.count(), db.days.count(), db.shots.count()])
    const touched = (await db.meta.get('settingsUpdatedAt'))?.value
    return [t?.updatedAt, m?.updatedAt, d?.updatedAt, ...counts, touched].join('|')
  })
  const started = useRef(false)
  useEffect(() => {
    if (sig == null) return
    const delay = started.current ? BACKUP_DELAY_MS : 5_000
    started.current = true
    const t = setTimeout(() => void runBackup(), delay)
    return () => clearTimeout(t)
  }, [sig])
  // Сделки с телефона: забрать при возврате в окно и раз в 5 минут, даже без своих правок.
  useEffect(() => {
    if (!isApp()) return
    const go = () => document.visibilityState === 'visible' && void runBackup()
    document.addEventListener('visibilitychange', go)
    const t = setInterval(go, 5 * 60_000)
    return () => {
      document.removeEventListener('visibilitychange', go)
      clearInterval(t)
    }
  }, [])
}
