import { tr } from '../lib/i18n'
import type { ReactNode } from 'react'
import { useRoute } from '../lib/route'
import { settings } from '../lib/settings'
import { journalsOf, useCurrentJournal } from '../lib/workspace'

const TABS = [
  { name: 'log', href: '#/', label: tr('Сделки') },
  { name: 'dashboard', href: '#/dashboard', label: tr('Итоги') },
  { name: 'calendar', href: '#/calendar', label: tr('Календарь') },
] as const

/** Шапка журнала одной тихой строкой: имя журнала, вкладки Сделки / Итоги / Календарь, справа фильтры. */
export function JournalHeader({ right }: { right?: ReactNode }) {
  const route = useRoute()
  const jid = useCurrentJournal()
  const name = journalsOf(settings).find((j) => j.id === jid)?.name ?? 'Live'
  return (
    <div className="mb-10 flex min-h-9 flex-wrap items-center justify-between gap-x-6 gap-y-3">
      <div className="flex items-center gap-4 text-[15px]">
        <h1 className="font-medium tracking-normal">{name}</h1>
        <span aria-hidden="true" className="text-quiet">·</span>
        <nav aria-label={tr('Разделы журнала')} className="flex gap-4">
          {TABS.map((t) => {
            const on = route.name === t.name
            return (
              <a key={t.name} href={t.href} aria-current={on ? 'page' : undefined} className={`py-1 transition-colors ${on ? 'text-fg' : 'text-faint hover:text-mute'}`}>
                {t.label}
              </a>
            )
          })}
        </nav>
      </div>
      {right}
    </div>
  )
}
