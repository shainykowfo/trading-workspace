import { tr } from '../lib/i18n'
import { useState } from 'react'
import { Button, Field, inputCls } from '../components/ui'
import { EMPTY_DAY, saveDay, useDay, type DayInput } from '../lib/days'
import { dayLabel, todayNy } from '../lib/time'

type FieldDef = { key: keyof DayInput; label: string; ph: string; rows: number }

const PRE: FieldDef[] = [
  { key: 'dol', label: 'DOL', ph: tr('Куда тянет цена: HTF FVG / ликвидность'), rows: 2 },
  { key: 'news', label: tr('Новости'), ph: tr('Red news и время; bank holiday, FOMC → SKIP'), rows: 2 },
  { key: 'plan', label: tr('План'), ph: tr('Что жду на открытии и где не торгую'), rows: 3 },
]
const POST: FieldDef[] = [
  { key: 'summary', label: tr('Итог'), ph: tr('Что было и как исполнил — одна строка'), rows: 2 },
  { key: 'lesson', label: tr('Урок'), ph: tr('Что повторить или убрать завтра — одна строка'), rows: 2 },
]

export function DayRoute({ date }: { date: string }) {
  const saved = useDay(date)
  if (saved === undefined) return null
  // key: при смене дня или приходе новой версии с синка форма начинается заново.
  return <DayForm key={`${date}:${saved?.rev ?? 0}`} date={date} base={saved ? pick(saved) : EMPTY_DAY} />
}

const pick = (d: DayInput): DayInput => ({ dol: d.dol, news: d.news, plan: d.plan, summary: d.summary, lesson: d.lesson })

function DayForm({ date, base }: { date: string; base: DayInput }) {
  const [value, setValue] = useState<DayInput>(base)
  const [saving, setSaving] = useState(false)
  const dirty = JSON.stringify(value) !== JSON.stringify(base)

  const save = async () => {
    setSaving(true)
    await saveDay(date, value)
  }

  const block = (title: string, hint: string, fields: FieldDef[]) => (
    <section className="card space-y-3 px-5 pt-4 pb-5">
      <h2 className="flex items-baseline justify-between gap-3 text-[13px] font-medium text-mute">
        {title}
        <span className="text-xs font-normal text-faint">{hint}</span>
      </h2>
      {fields.map((f) => (
        <Field key={f.key} label={f.label}>
          <textarea
            rows={f.rows}
            value={value[f.key]}
            onChange={(e) => setValue({ ...value, [f.key]: e.target.value })}
            placeholder={f.ph}
            className={`${inputCls} py-2.5 leading-snug`}
          />
        </Field>
      ))}
    </section>
  )

  return (
    <div className="space-y-3 md:space-y-4">
      <header className="flex items-end justify-between gap-4">
        <div>
          <h1 className="text-[22px] leading-tight font-medium tracking-[-0.02em] first-letter:uppercase">{dayLabel(date)}</h1>
          <p className="mt-0.5 text-sm text-mute">{date === todayNy() ? tr('Дневная карточка · сегодня') : tr('Дневная карточка')}</p>
        </div>
        <a href={`#/log/${date}`} className="text-sm text-fg underline decoration-control underline-offset-4 hover:decoration-fg">
          {tr('Сделки дня')}
        </a>
      </header>
      <div className="grid gap-3 md:grid-cols-2 md:gap-4">
        {block(tr('До 9:30'), tr('план'), PRE)}
        {block(tr('После 11:00'), tr('две строки итога'), POST)}
      </div>
      <div className="flex items-center justify-end gap-3">
        <span className="text-xs text-faint" aria-live="polite">
          {dirty ? tr('Есть несохранённое') : base !== EMPTY_DAY ? tr('Сохранено') : ''}
        </span>
        <Button kind="primary" onClick={save} disabled={!dirty || saving}>
          {tr('Сохранить день')}
        </Button>
      </div>
    </div>
  )
}
