// Язык интерфейса. Ключ перевода — русская строка; английские тексты лежат в en.ts.
// Язык читается один раз при загрузке: смена языка перезагружает страницу.
import { EN } from './en'
import { userProfile } from './userProfile'

export type Lang = 'en' | 'ru'
const KEY = 'tw.lang'
const local = userProfile?.lang ?? Object.values(import.meta.glob<{ lang?: Lang }>('../local/profile.ts', { eager: true }))[0]?.lang

function detect(): Lang {
  try {
    const saved = localStorage.getItem(KEY)
    if (saved === 'en' || saved === 'ru') return saved
    return local ?? (navigator.language.startsWith('ru') ? 'ru' : 'en')
  } catch {
    return 'ru'
  }
}

export const LANG = detect()
export const LOCALE = LANG === 'ru' ? 'ru-RU' : 'en-GB'

export function setLang(lang: Lang) {
  localStorage.setItem(KEY, lang)
  location.reload()
}

/** Перевод с подстановкой {0}, {1}… Пробелы по краям ключа сохраняются. */
export function tr(text: string, ...args: unknown[]): string {
  const key = text.trim()
  const out = LANG === 'ru' ? text : text.replace(key, () => EN[key] ?? key)
  return args.length ? out.replace(/\{(\d+)\}/g, (_, i: string) => String(args[Number(i)] ?? '')) : out
}
