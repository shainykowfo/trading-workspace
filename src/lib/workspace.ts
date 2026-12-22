// Рабочее пространство: страницы Setup и Risk Management, журналы, стаж в трейдинге.
// Страницы — workspace.json в data-репо (бэкап и откат как у сделок), картинки примеров — как скрины (shots/).
import { tr } from './i18n'
import { useSyncExternalStore } from 'react'
import type { Settings } from '../types'
import { db } from './db'
import { randomHex } from './ids'
import { compressImage } from './images'
import { profile } from './profile'
import { nowIso } from './time'

export interface SetupExample {
  title: string
  /** Путь картинки в db.shots (shots/YYYY/MM/page-setup_<id>.webp) или '' — без картинки. */
  image: string
}

export interface WorkspacePages {
  schema: 1
  updatedAt: string
  setup: { session: string; steps: string[]; skip: string[]; examples: SetupExample[] }
  /** note — пояснение под значением (как считать, пример). */
  risk: { rules: { label: string; value: string; note?: string }[] }
}

export const WORKSPACE_KEY = 'workspace'
export const WORKSPACE_PATH = 'workspace.json'
export const TRADING_SINCE = profile.tradingSince
export const DEFAULT_WORKSPACE = profile.workspace

export function normalizeWorkspace(v: unknown): WorkspacePages | null {
  const w = v as Partial<WorkspacePages> | null
  if (!w || w.schema !== 1 || typeof w.updatedAt !== 'string' || !w.setup || !w.risk) return null
  return w as WorkspacePages
}

/** Страницы из базы; при первом запуске — стартовые. */
export async function loadWorkspace(): Promise<WorkspacePages> {
  const row = normalizeWorkspace((await db.meta.get(WORKSPACE_KEY))?.value)
  if (row) return row
  await db.meta.put({ key: WORKSPACE_KEY, value: DEFAULT_WORKSPACE })
  return DEFAULT_WORKSPACE
}

export async function saveWorkspace(next: WorkspacePages): Promise<void> {
  const prev = normalizeWorkspace((await db.meta.get(WORKSPACE_KEY))?.value)
  const used = new Set(next.setup.examples.map((e) => e.image).filter(Boolean))
  const dropped = (prev?.setup.examples ?? []).map((e) => e.image).filter((p) => p && !used.has(p))
  await db.transaction('rw', db.meta, db.shots, async () => {
    await db.meta.put({ key: WORKSPACE_KEY, value: { ...next, updatedAt: nowIso() } })
    if (dropped.length) await db.shots.bulkDelete(dropped)
  })
}

/** Новая картинка примера: сжать как скрин сделки и положить в shots/. */
export async function addPageImage(file: Blob): Promise<string> {
  const c = await compressImage(file)
  const d = new Date()
  const path = `shots/${d.getFullYear()}/${String(d.getMonth() + 1).padStart(2, '0')}/page-setup_${randomHex()}.${c.ext}`
  await db.shots.put({ path, recordId: 'page-setup', blob: c.blob })
  return path
}

// ---------- стаж ----------

/** «1 г 2 мес 11 дн» от даты начала до now. */
export function tradingAge(since: string | null, now: Date): { text: string; days: number } {
  if (!since) return { text: '', days: 0 }
  const s = new Date(since)
  let months = (now.getFullYear() - s.getFullYear()) * 12 + now.getMonth() - s.getMonth()
  if (now.getDate() < s.getDate()) months--
  const anchor = new Date(s)
  anchor.setMonth(s.getMonth() + months)
  const days = Math.floor((now.getTime() - anchor.getTime()) / 86_400_000)
  const y = Math.floor(months / 12)
  const m = months % 12
  const parts = [y ? tr('{0} г', y) : '', m ? tr('{0} мес', m) : '', tr('{0} дн', days)].filter(Boolean)
  return { text: parts.join(' '), days: Math.floor((now.getTime() - s.getTime()) / 86_400_000) }
}

// ---------- журналы ----------

export interface Journal {
  id: string
  name: string
}

export const DEFAULT_JOURNALS: Journal[] = [
  { id: 'live', name: 'Live' },
  { id: 'backtest', name: tr('Бэктест') },
]

export const journalsOf = (s: Settings): Journal[] => (s.journals?.length ? s.journals : DEFAULT_JOURNALS)

/** Сделка без поля журнала — из основного live-журнала (все старые записи и демо). */
export const journalOf = (r: { journalId?: string | null }) => r.journalId || 'live'

const JKEY = 'tw.journal'
const listeners = new Set<() => void>()

export function getCurrentJournal(): string {
  try {
    return localStorage.getItem(JKEY) || 'live'
  } catch {
    return 'live'
  }
}

export function setCurrentJournal(id: string) {
  try {
    localStorage.setItem(JKEY, id)
  } catch {
    // без localStorage выбор живёт до перезагрузки
  }
  listeners.forEach((l) => l())
}

export function useCurrentJournal(): string {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb)
      return () => listeners.delete(cb)
    },
    getCurrentJournal,
    () => 'live',
  )
}
