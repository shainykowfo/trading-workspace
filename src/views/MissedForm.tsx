import { tr } from '../lib/i18n'
import { useLiveQuery } from 'dexie-react-hooks'
import { askConfirm } from '../components/confirm'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { ShotPicker } from '../components/shots'
import { Button, Chips, Empty, Field, Segmented, inputCls } from '../components/ui'
import { db } from '../lib/db'
import { MISS_QUESTIONS } from '../lib/reflection'
import { deleteMissed, draftsFromShots, saveMissed, type DraftShot } from '../lib/repo'
import { MOD } from '../lib/keys'
import { back } from '../lib/route'
import { settings as CURRENT } from '../lib/settings'
import { nyParts, nyToUtc, todayNy } from '../lib/time'
import type { Missed, Side } from '../types'

const REASONS = [...CURRENT.tags.skipReasons, tr('Не у экрана'), tr('Сомнение'), tr('Ждал цену лучше'), tr('Лимит сделок')]

export function MissedRoute({ id }: { id?: string }) {
  const m = useLiveQuery(() => (id ? db.missed.get(id) : undefined), [id])
  if (id && m === undefined) return null
  if (id && (!m || m.deletedAt)) return <Empty>{tr('Пропуск не найден.')}</Empty>
  return <MissedForm key={id ?? 'new'} initial={m} />
}

function MissedForm({ initial }: { initial?: Missed }) {
  const p = initial ? nyParts(initial.at) : null
  const [side, setSide] = useState<Side | null>(initial?.side ?? null)
  const [symbol, setSymbol] = useState(initial?.symbol ?? 'MNQ')
  const [date, setDate] = useState(() => p?.date ?? todayNy())
  const [time, setTime] = useState(p?.time ?? '')
  const [reason, setReason] = useState(initial?.reason ?? '')
  const [potential, setPotential] = useState(initial?.potentialR?.toString() ?? '')
  const [notes, setNotes] = useState(initial?.notes ?? '')
  const [drafts, setDrafts] = useState<DraftShot[]>(() => (initial ? draftsFromShots(initial.shots) : []))
  const [tried, setTried] = useState(false)

  const potentialR = potential.trim() === '' ? null : Number(potential.replace(',', '.'))
  const problems = [
    !/^\d{2}:\d{2}$/.test(time) && tr('время'),
    !reason.trim() && tr('причина'),
    potentialR !== null && !Number.isFinite(potentialR) && 'R',
  ].filter(Boolean) as string[]

  const save = async () => {
    setTried(true)
    if (problems.length) return
    await saveMissed({ symbol, side, at: nyToUtc(date, time), reason: reason.trim(), potentialR, notes: notes.trim() }, drafts, initial?.id)
    window.location.replace('#/log/missed')
  }

  const remove = async () => {
    if (!initial || !(await askConfirm(tr('Удалить пропуск?'), tr('Удалить')))) return
    await deleteMissed(initial.id)
    window.location.replace('#/')
  }

  const dirty = !initial && Boolean(side || time || reason || notes || drafts.length)
  const close = async () => {
    if (dirty && !(await askConfirm(tr('Закрыть без сохранения? Введённое пропадёт.'), tr('Закрыть')))) return
    back()
  }

  // Ctrl/⌘+Enter — сохранить, Esc — закрыть (как в форме сделки).
  const keys = useRef({ save, close })
  keys.current = { save, close }
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
        e.preventDefault()
        void keys.current.save()
      } else if (e.key === 'Escape' && !(e.target instanceof HTMLTextAreaElement)) keys.current.close()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  return (
    <div className="sheet-in min-h-dvh">
      <header className="sticky top-0 z-10 border-b border-white/[0.06] bg-ink/85 backdrop-blur-md">
        <div className="mx-auto flex max-w-[1120px] items-center gap-4 px-4 py-3 md:px-8">
          <button type="button" onClick={close} className="-ml-2 min-h-10 rounded-[10px] px-2 text-sm text-mute hover:text-fg" title={tr('Закрыть (Esc)')}>
            {tr('← Закрыть')}
          </button>
          <h1 className="text-[15px] font-medium">{initial ? tr('Пропуск') : tr('Новый пропуск')}</h1>
          <div className="flex-1" />
          {initial ? (
            <Button kind="danger" onClick={remove}>
              {tr('Удалить')}
            </Button>
          ) : null}
          <Button kind="primary" onClick={save}>
            {tr('Сохранить')}
            <kbd className="ml-2 hidden font-num text-[11px] font-normal opacity-60 md:inline">{MOD} ↵</kbd>
          </Button>
        </div>
      </header>

      <main className="mx-auto grid max-w-[1120px] gap-5 px-4 py-6 md:px-8 lg:grid-cols-[minmax(0,1fr)_380px]">
        <div className="space-y-5">
          {tried && problems.length ? (
            <p role="alert" className="rounded-[10px] border border-loss/40 bg-loss/10 px-4 py-2.5 text-sm text-loss">
              {tr('Не хватает: ')}{problems.join(', ')}.
            </p>
          ) : null}
          <Panel title={tr('Сетап')}>
            <p className="-mt-2 text-sm text-faint">{tr('Видел, но не взял. В P&L не идёт — только в разбор пропусков.')}</p>
            <div className="grid gap-3 sm:grid-cols-2">
              <Segmented
                label={tr('Направление')}
                value={side}
                onChange={setSide}
                options={[
                  { value: 'long', label: 'Long' },
                  { value: 'short', label: 'Short' },
                ]}
              />
              <Segmented
                label={tr('Инструмент')}
                value={symbol}
                onChange={setSymbol}
                options={[
                  { value: 'MNQ', label: 'MNQ' },
                  { value: 'NQ', label: 'NQ' },
                ]}
              />
            </div>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <div className="col-span-2">
                <Field label={tr('Дата (NY)')}>
                  <input type="date" className={inputCls} value={date} onChange={(e) => setDate(e.target.value)} />
                </Field>
              </div>
              <Field label={tr('Время, NY')}>
                <input type="time" className={`${inputCls} num`} value={time} onChange={(e) => setTime(e.target.value)} />
              </Field>
              <Field label={tr('Плановый R')}>
                <input inputMode="decimal" autoComplete="off" className={`${inputCls} num`} placeholder="2" value={potential} onChange={(e) => setPotential(e.target.value)} />
              </Field>
            </div>
          </Panel>
          <Panel title={tr('Почему пропустил')} bad={tried && !reason.trim()}>
            <Chips label={tr('Причина')} options={REASONS} selected={reason ? [reason] : []} onToggle={(v) => setReason(reason === v ? '' : v)} />
            <Field label={tr('Заметки')} hint={MISS_QUESTIONS[1].text}>
              <textarea autoComplete="off" rows={3} className={`${inputCls} py-2.5`} value={notes} onChange={(e) => setNotes(e.target.value)} />
            </Field>
          </Panel>
        </div>
        <div className="space-y-5">
          <Panel title={tr('Скриншоты · необязательно')}>
            <ShotPicker drafts={drafts} setDrafts={setDrafts} />
          </Panel>
        </div>
      </main>
    </div>
  )
}

function Panel({ title, bad, children }: { title: string; bad?: boolean; children: ReactNode }) {
  return (
    <section className={`card space-y-5 p-5 ${bad ? 'border-loss/50' : ''}`}>
      <h2 className="eyebrow">{title}</h2>
      {children}
    </section>
  )
}
