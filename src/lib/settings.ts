import type { Settings } from '../types'
import { db } from './db'
import { profile } from './profile'
import { nowIso } from './time'

// Стартовые значения; всё правится в настройках.
export const DEFAULT_SETTINGS: Settings = {
  schema: 1,
  timezone: 'America/New_York',
  window: { start: '09:30', end: '11:00' },
  defaultRiskCents: 25_000,
  maxTradesPerDay: 2,
  dailyLossLimitCents: null,
  checklist: profile.checklist,
  tags: profile.tags,
}

const KEY = 'settings'
/** Время последней правки настроек или аккаунтов — ключ LWW для settings.json. */
export const SETTINGS_TOUCH = 'settingsUpdatedAt'

/** Текущие настройки. Живая привязка ES-модуля: после loadSettings() все импорты видят новое значение. */
export let settings: Settings = DEFAULT_SETTINGS

export function normalizeSettings(v: unknown): Settings {
  const s = (v && typeof v === 'object' ? v : {}) as Partial<Settings>
  return {
    ...DEFAULT_SETTINGS,
    ...s,
    schema: 1,
    timezone: 'America/New_York',
    window: { ...DEFAULT_SETTINGS.window, ...s.window },
    checklist: Array.isArray(s.checklist) ? s.checklist : DEFAULT_SETTINGS.checklist,
    tags: { ...DEFAULT_SETTINGS.tags, ...s.tags },
  }
}

export async function loadSettings(): Promise<Settings> {
  const row = await db.meta.get(KEY)
  settings = row?.value ? normalizeSettings(row.value) : DEFAULT_SETTINGS
  return settings
}

export async function touchSettings(at = nowIso()): Promise<void> {
  await db.meta.put({ key: SETTINGS_TOUCH, value: at })
}

export async function saveSettings(next: Settings): Promise<void> {
  settings = normalizeSettings(next)
  await db.meta.put({ key: KEY, value: settings })
  await touchSettings()
}

/** Настройки, пришедшие синком: без новой отметки времени (она приходит из файла). */
export async function saveSettingsFromSync(next: Settings): Promise<void> {
  settings = next
  await db.meta.put({ key: KEY, value: next })
}
