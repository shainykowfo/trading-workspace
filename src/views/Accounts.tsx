import { tr } from '../lib/i18n'
import { useState } from 'react'
import { Button, Field, inputCls } from '../components/ui'
import { saveAccount, useAccounts } from '../lib/accounts'
import { centsToInput, parseUsd, usd } from '../lib/format'
import type { Account } from '../types'

type Draft = { id?: string; name: string; daily: string; max: string; closed: boolean }

const toDraft = (a?: Account): Draft =>
  a
    ? { id: a.id, name: a.name, daily: centsToInput(a.dailyLossCents), max: centsToInput(a.maxLossCents), closed: a.closed }
    : { name: '', daily: '', max: '', closed: false }

/** Аккаунты prop-фирм: у каждого свой дневной лимит убытка — по правилам фирмы. */
export function AccountsEditor() {
  const accounts = useAccounts()
  const [edit, setEdit] = useState<Draft | null>(null)
  if (!accounts) return null

  return (
    <section>
      <h2 className="flex items-baseline justify-between px-1 pb-2 eyebrow">
        {tr('Аккаунты')}
        {!edit ? (
          <button type="button" onClick={() => setEdit(toDraft())} className="min-h-11 text-sm text-fg hover:text-mute">
            {tr('+ Добавить')}
          </button>
        ) : null}
      </h2>
      {edit ? <AccountForm draft={edit} onDone={() => setEdit(null)} /> : null}
      {accounts.length ? (
        <ul className="mt-2 overflow-hidden card">
          {accounts.map((a) => (
            <li key={a.id} className="border-b border-line last:border-0">
              <button type="button" onClick={() => setEdit(toDraft(a))} className="flex min-h-14 w-full items-center gap-3 px-[22px] py-3 text-left hover:bg-raised">
                <span className="min-w-0 flex-1">
                  <span className={`block truncate text-sm ${a.closed ? 'text-faint line-through' : ''}`}>{a.name}</span>
                  <span className="num block text-xs text-faint">
                    {a.dailyLossCents === null ? tr('без дневного лимита') : tr('дневной лимит {0}', usd(a.dailyLossCents))}
                    {a.maxLossCents === null ? '' : ` · max loss ${usd(a.maxLossCents)}`}
                  </span>
                </span>
                <span className="text-xs text-faint">{a.closed ? tr('закрыт') : tr('Изменить')}</span>
              </button>
            </li>
          ))}
        </ul>
      ) : !edit ? (
        <p className="card px-[22px] py-4 text-sm text-mute">{tr('Добавьте аккаунт — его дневной лимит убытка появится в блоке «Сегодня».')}</p>
      ) : null}
    </section>
  )
}

function AccountForm({ draft, onDone }: { draft: Draft; onDone: () => void }) {
  const [d, setD] = useState(draft)
  const daily = d.daily.trim() === '' ? null : parseUsd(d.daily)
  const max = d.max.trim() === '' ? null : parseUsd(d.max)
  const bad = !d.name.trim() || (d.daily.trim() !== '' && !(daily && daily > 0)) || (d.max.trim() !== '' && !(max && max > 0))

  const submit = async () => {
    if (bad) return
    await saveAccount({ id: d.id, name: d.name.trim(), dailyLossCents: daily && Math.abs(daily), maxLossCents: max && Math.abs(max), closed: d.closed })
    onDone()
  }

  return (
    <form
      className="space-y-3 card px-[22px] py-4"
      onSubmit={(e) => {
        e.preventDefault()
        void submit()
      }}
    >
      <Field label={tr('Название')}>
        <input className={`${inputCls} bg-raised`} value={d.name} placeholder="Lucid Flex 25K" onChange={(e) => setD({ ...d, name: e.target.value })} />
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label={tr('Дневной лимит, $')} hint={tr('Пусто — у фирмы нет')}>
          <input className={`${inputCls} num bg-raised`} inputMode="decimal" value={d.daily} placeholder="500" onChange={(e) => setD({ ...d, daily: e.target.value })} />
        </Field>
        <Field label="Max loss, $" hint={tr('Для справки')}>
          <input className={`${inputCls} num bg-raised`} inputMode="decimal" value={d.max} placeholder="1000" onChange={(e) => setD({ ...d, max: e.target.value })} />
        </Field>
      </div>
      {d.id ? (
        <label className="flex min-h-11 items-center gap-3 text-sm text-mute">
          <input type="checkbox" className="size-5 accent-white" checked={d.closed} onChange={(e) => setD({ ...d, closed: e.target.checked })} />
          {tr('Закрыт или слит — убрать из выбора')}
        </label>
      ) : null}
      <div className="flex justify-end gap-2">
        <Button onClick={onDone}>{tr('Отмена')}</Button>
        <Button kind="primary" type="submit" disabled={bad}>
          {tr('Сохранить')}
        </Button>
      </div>
    </form>
  )
}
