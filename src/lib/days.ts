// Дневная карточка: одна запись на день NY, id = дата. Файл в data-репо — days/YYYY-MM-DD.md.
import { tr } from './i18n'
import { useLiveQuery } from 'dexie-react-hooks'
import type { DayNote } from '../types'
import { db, getDeviceId } from './db'
import { nowIso } from './time'

export type DayInput = Pick<DayNote, 'dol' | 'news' | 'plan' | 'summary' | 'lesson'>

export const EMPTY_DAY: DayInput = { dol: '', news: '', plan: '', summary: '', lesson: '' }

export function useDay(date: string): DayNote | null | undefined {
  return useLiveQuery(async () => (await db.days.get(date)) ?? null, [date])
}

export async function saveDay(date: string, input: DayInput): Promise<void> {
  const deviceId = await getDeviceId()
  const now = nowIso()
  await db.transaction('rw', db.days, async () => {
    const prev = await db.days.get(date)
    await db.days.put({
      ...input,
      id: date,
      date,
      kind: 'day',
      schema: 1,
      createdAt: prev?.createdAt ?? now,
      updatedAt: now,
      rev: (prev?.rev ?? 0) + 1,
      deviceId,
      deletedAt: null,
    })
  })
}

/** Markdown для data-репо: JSON-шапка (машине) + текст (человеку и коучу). */
export function dayToMarkdown(d: DayNote): string {
  const body = [
    `# ${d.date}`,
    '',
    tr('## До 9:30'),
    `**DOL:** ${d.dol}`,
    tr('**Новости:** {0}', d.news),
    tr('**План:** {0}', d.plan),
    '',
    tr('## После 11:00'),
    tr('**Итог:** {0}', d.summary),
    tr('**Урок:** {0}', d.lesson),
    '',
  ].join('\n')
  return `---\n${JSON.stringify(d)}\n---\n${body}`
}

export function dayFromMarkdown(text: string): DayNote | null {
  const m = /^---\n(.*?)\n---\n/s.exec(text)
  if (!m) return null
  try {
    const d = JSON.parse(m[1]) as DayNote
    return d.kind === 'day' && /^\d{4}-\d{2}-\d{2}$/.test(d.date) ? d : null
  } catch {
    return null
  }
}
