// Отображение базы в файлы data-репо и обратно. Им пользуются синк и ZIP-экспорт.
//   trades/YYYY/MM/<id>.json · missed/YYYY/MM/<id>.json · days/YYYY-MM-DD.md
//   settings.json · shots/YYYY/MM/<tradeId>_<shotId>.webp · reviews/<tradeId>.md (только чтение)
import type { Account, DayNote, JournalRecord, Missed, Review, Settings, SyncedSettings, Trade } from '../types'
import { db, getDeviceId } from './db'
import { dayFromMarkdown, dayToMarkdown } from './days'
import { recordPath } from './ids'
import { normalizeSettings, SETTINGS_TOUCH, settings as current } from './settings'
import { normalizeWorkspace, WORKSPACE_KEY, WORKSPACE_PATH, type WorkspacePages } from './workspace'

export type TextRec = JournalRecord | DayNote | SyncedSettings | WorkspacePages

/** JSON с отсортированными ключами: одинаковая запись даёт одинаковые байты (и SHA) на всех устройствах. */
export function canonical(v: unknown): string {
  const sort = (x: unknown): unknown =>
    Array.isArray(x)
      ? x.map(sort)
      : x && typeof x === 'object'
        ? Object.fromEntries(
            Object.keys(x as object)
              .sort()
              .map((k) => [k, sort((x as Record<string, unknown>)[k])]),
          )
        : x
  return JSON.stringify(sort(v), null, 2) + '\n'
}

export const dayPath = (date: string) => `days/${date}.md`
export const SETTINGS_PATH = 'settings.json'

export type FileKind = 'trade' | 'missed' | 'day' | 'settings' | 'workspace' | 'shot' | 'review' | 'other'

export function kindOf(path: string): FileKind {
  if (/^trades\/\d{4}\/\d{2}\/[^/]+\.json$/.test(path)) return 'trade'
  if (/^missed\/\d{4}\/\d{2}\/[^/]+\.json$/.test(path)) return 'missed'
  if (/^days\/\d{4}-\d{2}-\d{2}\.md$/.test(path)) return 'day'
  if (path === SETTINGS_PATH) return 'settings'
  if (path === WORKSPACE_PATH) return 'workspace'
  if (/^shots\/\d{4}\/\d{2}\/[^/]+\.(webp|jpg)$/.test(path)) return 'shot'
  if (/^reviews\/[^/]+\.md$/.test(path)) return 'review'
  return 'other'
}

/** Текстовые файлы, которые пишет это устройство (без скриншотов). */
export async function localTextFiles(): Promise<Map<string, { text: string; rec: TextRec }>> {
  const out = new Map<string, { text: string; rec: TextRec }>()
  for (const t of await db.trades.toArray()) out.set(recordPath(t), { text: canonical(t), rec: t })
  for (const m of await db.missed.toArray()) out.set(recordPath(m), { text: canonical(m), rec: m })
  for (const d of await db.days.toArray()) out.set(dayPath(d.date), { text: dayToMarkdown(d), rec: d })
  const s = await localSettings()
  if (s) out.set(SETTINGS_PATH, { text: canonical(s), rec: s })
  const w = normalizeWorkspace((await db.meta.get(WORKSPACE_KEY))?.value)
  if (w) out.set(WORKSPACE_PATH, { text: canonical(w), rec: w })
  return out
}

/** settings.json: есть, только если настройки или аккаунты правили на каком-то устройстве. */
export async function localSettings(): Promise<SyncedSettings | null> {
  const touched = await db.meta.get(SETTINGS_TOUCH)
  if (typeof touched?.value !== 'string') return null
  const accounts = (await db.meta.get('accounts'))?.value
  return {
    schema: 1,
    updatedAt: touched.value,
    deviceId: await getDeviceId(),
    accounts: Array.isArray(accounts) ? (accounts as Account[]) : [],
    settings: current,
  }
}

export function parseRecord(path: string, text: string): Trade | Missed | DayNote | SyncedSettings | WorkspacePages | null {
  try {
    switch (kindOf(path)) {
      case 'trade': {
        const t = JSON.parse(text) as Trade
        return t.kind === 'trade' && typeof t.id === 'string' ? t : null
      }
      case 'missed': {
        const m = JSON.parse(text) as Missed
        return m.kind === 'missed' && typeof m.id === 'string' ? m : null
      }
      case 'day':
        return dayFromMarkdown(text)
      case 'workspace':
        return normalizeWorkspace(JSON.parse(text))
      case 'settings': {
        const s = JSON.parse(text) as SyncedSettings
        return s.schema === 1 && typeof s.updatedAt === 'string' ? { ...s, settings: normalizeSettings(s.settings) } : null
      }
      default:
        return null
    }
  } catch {
    return null
  }
}

/** reviews/<tradeId>.md: необязательная шапка `---\ntradeUpdatedAt: ...\n---`. */
export function parseReview(path: string, text: string, sha: string): Review {
  const tradeId = path.slice('reviews/'.length, -'.md'.length)
  const m = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/.exec(text)
  const at = m ? /tradeUpdatedAt:\s*"?([^"\n]+)"?/.exec(m[1])?.[1]?.trim() ?? null : null
  return { tradeId, tradeUpdatedAt: at, markdown: m ? text.slice(m[0].length) : text, sha }
}

export type { Settings }
