import { tr } from '../lib/i18n'
import { useLiveQuery } from 'dexie-react-hooks'
import { askConfirm } from '../components/confirm'
import { useEffect, useState, type ReactNode } from 'react'
import { SHOT_KINDS, ShotImage } from '../components/shots'
import { CoachReview } from '../components/coach'
import { Button, Empty } from '../components/ui'
import { db } from '../lib/db'
import { patchTrade } from '../lib/repo'
import { back, go } from '../lib/route'
import { dayLabel, nowIso, nyParts } from '../lib/time'
import type { Shot } from '../types'

export function TradeCard({ id }: { id: string }) {
  const trade = useLiveQuery(() => db.trades.get(id), [id])
  const [viewer, setViewer] = useState<Shot | null>(null)
  if (trade === undefined) return null
  if (!trade || trade.deletedAt) return <Empty>{tr('Сделка не найдена или удалена.')}</Empty>

  const t = trade
  const e = nyParts(t.entryAt)

  const remove = async () => {
    if (!(await askConfirm(tr('Удалить сделку? Она пропадёт из журнала и метрик.'), tr('Удалить')))) return
    await patchTrade(t.id, { deletedAt: nowIso() })
    go('#/')
  }

  const [first, ...rest] = t.shots

  return (
    <article className="space-y-6">
      <div className="flex items-center justify-between">
        <button type="button" onClick={() => back()} className="-ml-2 min-h-10 rounded-[10px] px-2 text-sm text-mute hover:text-fg">
          {tr('← Журнал')}
        </button>
        <Button onClick={() => go(`#/edit/${t.id}`)}>{tr('Изменить')}</Button>
      </div>

      <header className="flex flex-wrap items-end justify-between gap-x-10 gap-y-4">
        <div>
          <h1 className="text-sm font-normal text-mute">
            <span className="inline-block first-letter:uppercase">{dayLabel(e.date)}</span> · <span className={t.side === 'long' ? 'text-gain' : 'text-loss'}>{t.side === 'long' ? 'Long' : 'Short'}</span>{tr(' · вход ')}<span className="num">{e.time}</span> NY
            {t.archived ? <span className="ml-2 rounded-full border border-line px-2 py-0.5 text-xs text-faint">{tr('в архиве')}</span> : null}
          </h1>
          <div className="mt-2 flex items-baseline gap-3">
            <span className={`num text-[44px] leading-none tracking-[-0.03em] ${t.r === null ? 'text-faint' : t.r > 0 ? 'text-gain' : t.r < 0 ? 'text-loss' : 'text-be'}`}>
              {t.r === null ? '—' : `${t.r > 0 ? '+' : t.r < 0 ? '−' : ''}${Math.abs(t.r).toFixed(2)}`}
            </span>
            <span className="text-base text-mute">R</span>
          </div>
        </div>
      </header>

      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="space-y-6">
          {first ? (
            <section className="space-y-3">
              <ShotButton s={first} big onOpen={setViewer} />
              {rest.length ? (
                <ul className="grid grid-cols-2 gap-3 md:grid-cols-3">
                  {rest.map((s) => (
                    <li key={s.id}>
                      <ShotButton s={s} onOpen={setViewer} />
                    </li>
                  ))}
                </ul>
              ) : null}
            </section>
          ) : (
            <div className="card grid min-h-40 place-items-center text-sm text-faint">{tr('Скриншотов нет')}</div>
          )}

          {t.notes ? (
            <section className="card p-5">
              <h2 className="mb-2 eyebrow">{tr('Заметки')}</h2>
              <p className="max-w-prose leading-relaxed whitespace-pre-wrap">{t.notes}</p>
            </section>
          ) : null}

          <CoachReview trade={t} />
        </div>

        <aside className="space-y-5 lg:sticky lg:top-6">
          <dl className="card divide-y divide-white/[0.06] text-sm">
            <Fact k={tr('Вход')} v={<span className="num">{e.time} NY</span>} />
            <Fact k={tr('Исход')} v={t.outcome === 'win' ? <span className="text-gain">{tr('Профит')}</span> : t.outcome === 'loss' ? <span className="text-loss">{tr('Убыток')}</span> : <span className="text-be">BE</span>} />
            <Fact k={tr('По правилам')} v={t.followedRules ? <span className="text-gain">{tr('Да')}</span> : <span className="text-loss">{tr('Нет')}</span>} />
            {t.outsideWindow ? <Fact k={tr('Окно')} v={<span className="text-warn">{tr('Вход вне окна')}</span>} /> : null}
          </dl>

          {t.violations.length || t.setup.length || t.mistakes.length || t.keyLevel?.length || t.trigger?.length || t.target?.length || t.flags?.length || t.rr ? (
            <div className="card space-y-4 p-5">
              {t.rr ? <Fact k={tr('RR до цели')} v={<span className="num">{t.rr}</span>} /> : null}
              <Tags title={tr('Отметки')} items={t.flags ?? []} cls="border-warn/40 text-warn" />
              <Tags title={tr('Нарушения')} items={t.violations} cls="border-loss/40 text-loss" />
              <Tags title="Key Level" items={t.keyLevel ?? []} cls="border-white/10 bg-white/[0.05] text-fg" />
              <Tags title="Trigger" items={t.trigger ?? []} cls="border-white/10 bg-white/[0.05] text-fg" />
              <Tags title="Target" items={t.target ?? []} cls="border-white/10 bg-white/[0.05] text-fg" />
              <Tags title="Setup" items={t.setup} cls="border-white/10 bg-white/[0.05] text-fg" />
              <Tags title={tr('Ошибки')} items={t.mistakes} cls="border-warn/40 text-warn" />
            </div>
          ) : null}

          <div className="card flex flex-col p-1.5">
            <Button onClick={() => patchTrade(t.id, { toReview: !t.toReview })}>{t.toReview ? tr('Убрать из разбора') : tr('Отправить на разбор')}</Button>
            <Button onClick={() => patchTrade(t.id, { archived: !t.archived })}>{t.archived ? tr('Вернуть из архива') : tr('В архив')}</Button>
            <Button kind="danger" onClick={remove}>
              {tr('Удалить')}
            </Button>
          </div>
        </aside>
      </div>

      {viewer ? <Viewer shot={viewer} onClose={() => setViewer(null)} /> : null}
    </article>
  )
}

const kindLabel = (s: Shot) => SHOT_KINDS.find((k) => k.kind === s.kind)?.label ?? s.kind

function ShotButton({ s, big, onOpen }: { s: Shot; big?: boolean; onOpen: (s: Shot) => void }) {
  return (
    <button
      type="button"
      onClick={() => onOpen(s)}
      className="group block w-full overflow-hidden rounded-[14px] border border-white/[0.08] bg-white/[0.02] text-left transition-colors hover:border-white/20"
    >
      <ShotImage path={s.path} w={s.w} h={s.h} alt={kindLabel(s)} className={`w-full object-cover ${big ? 'aspect-[16/9]' : 'aspect-video'}`} />
      <span className="flex items-center justify-between px-3.5 py-2 text-xs text-mute">
        {kindLabel(s)}
        <span className="text-faint opacity-0 transition-opacity group-hover:opacity-100">{tr('Открыть')}</span>
      </span>
    </button>
  )
}

function Fact({ k, v }: { k: string; v: ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-4 px-5 py-3">
      <dt className="text-faint">{k}</dt>
      <dd className="text-right">{v}</dd>
    </div>
  )
}

function Tags({ title, items, cls }: { title: string; items: string[]; cls: string }) {
  if (!items.length) return null
  return (
    <div>
      <h2 className="mb-1.5 eyebrow">{title}</h2>
      <ul className="flex flex-wrap gap-1.5">
        {items.map((i) => (
          <li key={i} className={`rounded-full border px-3 py-1 text-sm ${cls}`}>
            {i}
          </li>
        ))}
      </ul>
    </div>
  )
}

function Viewer({ shot, onClose }: { shot: Shot; onClose: () => void }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])
  return (
    <div role="dialog" aria-modal="true" aria-label={kindLabel(shot)} className="fixed inset-0 z-50 flex flex-col overscroll-contain bg-ink/97" onClick={onClose}>
      <div className="flex justify-end p-3 pt-[max(0.75rem,env(safe-area-inset-top))]">
        <Button onClick={onClose}>{tr('Закрыть')}</Button>
      </div>
      <div className="flex flex-1 items-center justify-center overflow-auto p-2">
        <ShotImage path={shot.path} w={shot.w} h={shot.h} alt={kindLabel(shot)} className="h-auto w-auto max-h-full max-w-full object-contain" />
      </div>
    </div>
  )
}

