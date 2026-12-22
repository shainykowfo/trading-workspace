import { tr } from '../lib/i18n'
import { useEffect, useState, type ReactNode } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { ShotImage } from '../components/shots'
import { Button, Field, inputCls } from '../components/ui'
import { db } from '../lib/db'
import { addPageImage, loadWorkspace, normalizeWorkspace, saveWorkspace, WORKSPACE_KEY, type WorkspacePages } from '../lib/workspace'

function usePages(): WorkspacePages | undefined {
  useEffect(() => void loadWorkspace(), [])
  return normalizeWorkspace(useLiveQuery(() => db.meta.get(WORKSPACE_KEY))?.value) ?? undefined
}

function Head({ title, sub, action }: { title: string; sub?: ReactNode; action?: ReactNode }) {
  return (
    <header className="flex min-h-9 flex-wrap items-center justify-between gap-x-6 gap-y-3">
      <div className="flex flex-wrap items-center gap-4 text-[15px]">
        <h1 className="font-medium tracking-normal">{title}</h1>
        {sub}
      </div>
      {action}
    </header>
  )
}

const lines = (s: string) => s.split('\n').map((x) => x.trim()).filter(Boolean)

/** «DOL → 15m+ FVG / LIQ»: слева что, справа где. */
function Step({ n, text }: { n: number; text: string }) {
  const [what, ...rest] = text.split('→')
  return (
    <li className="flex items-baseline gap-4 py-3">
      <span className="num w-6 shrink-0 text-right text-[22px] leading-none font-medium text-faint">{n}</span>
      <span className="text-[17px] leading-snug">
        <span className="font-medium">{what.trim()}</span>
        {rest.length ? <span className="text-mute"> → {rest.join('→').trim()}</span> : null}
      </span>
    </li>
  )
}

// ---------- Setup ----------

export function SetupPage() {
  const ws = usePages()
  const [edit, setEdit] = useState(false)
  const [open, setOpen] = useState<string | null>(null)
  if (!ws) return <p className="text-sm text-mute">{tr('Загружаю…')}</p>
  const s = ws.setup
  if (edit) return <SetupEditor ws={ws} done={() => setEdit(false)} />
  return (
    <div className="space-y-8">
      <Head
        title="Setup"
        sub={<span className="num text-faint">{s.session}</span>}
        action={<Button onClick={() => setEdit(true)}>{tr('Изменить')}</Button>}
      />
      <section aria-label={tr('Примеры')} className="grid gap-4 md:grid-cols-2">
        {s.examples.map((e, i) => (
          <figure key={i} className="card overflow-hidden">
            <button type="button" className="block w-full cursor-zoom-in" onClick={() => e.image && setOpen(e.image)} aria-label={tr('Открыть пример: {0}', e.title)}>
              <ShotImage path={e.image || undefined} alt={e.title} className="aspect-[4/3] w-full bg-black object-contain" w={1149} h={861} />
            </button>
            <figcaption className="px-4 py-3 text-sm">
              <span className="eyebrow mr-2">{tr('Пример ')}{i + 1}</span>
              {e.title}
            </figcaption>
          </figure>
        ))}
      </section>
      <div className="grid gap-4 md:grid-cols-2">
        <section className="card px-6 pt-5 pb-3">
          <h2 className="eyebrow">{tr('Модель')}</h2>
          <ol className="divide-y divide-line">
            {s.steps.map((t, i) => (
              <Step key={i} n={i + 1} text={t} />
            ))}
          </ol>
        </section>
        <section className="card px-6 py-5">
          <h2 className="eyebrow">{tr('Skip — не входить')}</h2>
          <ul className="mt-3 space-y-2.5">
            {s.skip.map((t, i) => (
              <li key={i} className="flex items-start gap-3 text-[15px]">
                <span aria-hidden="true" className="mt-[7px] size-2 shrink-0 rounded-full bg-loss" />
                {t}
              </li>
            ))}
          </ul>
        </section>
      </div>
      {open ? (
        <div role="dialog" aria-label={tr('Пример')} className="fixed inset-0 z-50 grid place-items-center bg-black/85 p-4" onClick={() => setOpen(null)}>
          <ShotImage path={open} alt={tr('Пример сетапа')} className="max-h-full max-w-full object-contain" w={1149} h={861} />
        </div>
      ) : null}
    </div>
  )
}

function SetupEditor({ ws, done }: { ws: WorkspacePages; done: () => void }) {
  const [session, setSession] = useState(ws.setup.session)
  const [steps, setSteps] = useState(ws.setup.steps.join('\n'))
  const [skip, setSkip] = useState(ws.setup.skip.join('\n'))
  const [examples, setExamples] = useState(ws.setup.examples)
  const [busy, setBusy] = useState(false)
  const setEx = (i: number, patch: Partial<(typeof examples)[number]>) => setExamples((xs) => xs.map((x, j) => (j === i ? { ...x, ...patch } : x)))
  const save = async () => {
    setBusy(true)
    await saveWorkspace({ ...ws, setup: { session: session.trim(), steps: lines(steps), skip: lines(skip), examples } })
    setBusy(false)
    done()
  }
  return (
    <div className="space-y-5">
      <Head title={tr('Setup — правка')} action={<span className="flex gap-2"><Button onClick={done}>{tr('Отмена')}</Button><Button kind="primary" onClick={save} disabled={busy}>{tr('Сохранить')}</Button></span>} />
      <div className="card space-y-4 px-5 pt-4 pb-5">
        <Field label={tr('Сессия и инструмент')}>
          <input className={inputCls} value={session} onChange={(e) => setSession(e.target.value)} />
        </Field>
        <Field label={tr('Шаги модели')} hint={tr('По строке на шаг; «→» отделяет что от где.')}>
          <textarea className={`${inputCls} min-h-28`} value={steps} onChange={(e) => setSteps(e.target.value)} />
        </Field>
        <Field label="Skip" hint={tr('По строке на условие.')}>
          <textarea className={`${inputCls} min-h-24`} value={skip} onChange={(e) => setSkip(e.target.value)} />
        </Field>
      </div>
      <div className="grid gap-4 md:grid-cols-2">
        {examples.map((e, i) => (
          <div key={i} className="card space-y-3 p-4">
            <ShotImage path={e.image || undefined} alt={e.title} className="aspect-[4/3] w-full rounded-lg bg-black object-contain" w={1149} h={861} />
            <input className={inputCls} value={e.title} onChange={(ev) => setEx(i, { title: ev.target.value })} aria-label={tr('Подпись примера')} />
            <div className="flex flex-wrap items-center gap-2">
              <label className="cursor-pointer rounded-[10px] px-4 py-2 text-sm hover:bg-raised">
                {tr('Заменить картинку')}
                <input
                  type="file"
                  accept="image/*"
                  className="sr-only"
                  onChange={async (ev) => {
                    const f = ev.target.files?.[0]
                    if (f) setEx(i, { image: await addPageImage(f) })
                  }}
                />
              </label>
              <Button kind="danger" onClick={() => setExamples((xs) => xs.filter((_, j) => j !== i))}>
                {tr('Убрать пример')}
              </Button>
            </div>
          </div>
        ))}
      </div>
      <Button onClick={() => setExamples((xs) => [...xs, { title: tr('Новый пример'), image: '' }])}>{tr('+ Пример')}</Button>
    </div>
  )
}

// ---------- Risk Management ----------

/** Пояснение под цифрой: первое предложение — подпись, остальное — по клику «Подробнее». */
function Note({ text, className = '' }: { text?: string; className?: string }) {
  if (!text) return null
  const m = text.trim().match(/^(.+?[.!?])\s+([\s\S]+)$/)
  const head = (m ? m[1] : text.trim()).replace(/\.$/, '')
  const more = m?.[2]
  return (
    <div className={`text-[13px] leading-relaxed text-mute ${className}`}>
      <p>{head}</p>
      {more ? (
        <details className="mt-1">
          <summary className="w-fit cursor-pointer text-faint select-none hover:text-fg">{tr('Подробнее')}</summary>
          <p className="mt-1">{more}</p>
        </details>
      ) : null}
    </div>
  )
}

type Rule = WorkspacePages['risk']['rules'][number]

/** Правила вида «Счёт — правила» / «Счёт — риск» собираются в карточку счёта, остальные — общие. */
function splitRules(rules: Rule[]) {
  const general: Rule[] = []
  const accounts = new Map<string, Record<string, Rule>>()
  for (const r of rules) {
    const m = r.label.match(/^(.+?)\s+—\s+(.+)$/)
    if (!m) { general.push(r); continue }
    const acc = accounts.get(m[1]) ?? {}
    acc[m[2].toLowerCase()] = r
    accounts.set(m[1], acc)
  }
  return { general, accounts: [...accounts.entries()] }
}

export function RiskPage() {
  const ws = usePages()
  const [edit, setEdit] = useState(false)
  if (!ws) return <p className="text-sm text-mute">{tr('Загружаю…')}</p>
  if (edit) return <RiskEditor ws={ws} done={() => setEdit(false)} />
  const { general, accounts } = splitRules(ws.risk.rules)
  // Главная цифра экрана — риск на Funded; нет такой строки — первое правило.
  const main = general.find((r) => /funded/i.test(r.label)) ?? general[0]
  const rest = general.filter((r) => r !== main)
  return (
    <div className="space-y-8">
      <Head title="Risk Management" action={<Button onClick={() => setEdit(true)}>{tr('Изменить')}</Button>} />
      {main ? (
        <section aria-label={tr('Общие правила')} className="grid gap-10 lg:grid-cols-[1.35fr_1fr] lg:gap-14">
          <div className="min-w-0">
            <p className="text-sm text-faint">{main.label}</p>
            <p className="num mt-6 text-[clamp(64px,8vw,128px)] leading-[0.9] font-medium tracking-[-0.05em] break-words text-gain">{main.value}</p>
            <Note text={main.note} className="mt-6 max-w-[52ch]" />
          </div>
          <div className="flex flex-col gap-4">
            {rest.map((r, i) => (
              <div key={i} className="card min-w-0 px-6 py-5">
                <div className="flex items-baseline justify-between gap-4">
                  <p className="text-[13px] text-faint">{r.label}</p>
                  <p className="num text-[28px] leading-tight font-medium tracking-[-0.02em] break-words">{r.value}</p>
                </div>
                <Note text={r.note} className="mt-2" />
              </div>
            ))}
          </div>
        </section>
      ) : null}
      {accounts.length ? (
        <section aria-label={tr('Счета')} className="grid gap-4 md:grid-cols-3">
          {accounts.map(([name, parts]) => {
            const rules = parts[tr('правила')]
            const risk = parts[tr('риск')]
            return (
              <div key={name} className="card min-w-0 space-y-4 px-6 py-5">
                <h2 className="text-[15px] font-medium">{name}</h2>
                {rules ? (
                  <div>
                    <p className="eyebrow">{tr('Цель и MLL')}</p>
                    <p className="mt-1 text-[15px] font-medium break-words">{rules.value}</p>
                  </div>
                ) : null}
                {risk ? (
                  <div>
                    <p className="eyebrow">{tr('Риск на сделку')}</p>
                    <p className="mt-1 text-[15px] font-medium break-words">{risk.value}</p>
                    <Note text={risk.note} className="mt-1" />
                  </div>
                ) : null}
                {rules?.note ? (
                  <details className="group border-t border-line pt-3">
                    <summary className="cursor-pointer text-[13px] text-mute select-none hover:text-fg">{tr('Правила фирмы')}</summary>
                    <div className="mt-2 space-y-2 text-[13px] leading-relaxed text-mute">
                      {rules.note.split(/\s(?=Funded:)/).map((p, i) => <p key={i}>{p}</p>)}
                    </div>
                  </details>
                ) : null}
                {Object.entries(parts)
                  .filter(([k]) => k !== tr('правила') && k !== tr('риск'))
                  .map(([k, r]) => (
                    <div key={k}>
                      <p className="eyebrow">{k}</p>
                      <p className="mt-1 text-[15px] font-medium break-words">{r.value}</p>
                      <Note text={r.note} className="mt-1" />
                    </div>
                  ))}
              </div>
            )
          })}
        </section>
      ) : null}
    </div>
  )
}

function RiskEditor({ ws, done }: { ws: WorkspacePages; done: () => void }) {
  const [text, setText] = useState(ws.risk.rules.map((r) => `${r.label}: ${r.value}${r.note ? ` | ${r.note}` : ''}`).join('\n'))
  const save = async () => {
    const rules = lines(text).map((l) => {
      const i = l.indexOf(':')
      if (i <= 0) return { label: l, value: '' }
      const [value, ...note] = l.slice(i + 1).split('|')
      return { label: l.slice(0, i).trim(), value: value.trim(), ...(note.length ? { note: note.join('|').trim() } : {}) }
    })
    await saveWorkspace({ ...ws, risk: { rules } })
    done()
  }
  return (
    <div className="space-y-5">
      <Head title={tr('Risk Management — правка')} action={<span className="flex gap-2"><Button onClick={done}>{tr('Отмена')}</Button><Button kind="primary" onClick={save}>{tr('Сохранить')}</Button></span>} />
      <div className="card px-6 py-5">
        <Field label={tr('Правила')} hint={tr('По строке: «Название: значение | пояснение» (пояснение необязательно).')}>
          <textarea className={`${inputCls} min-h-32`} value={text} onChange={(e) => setText(e.target.value)} />
        </Field>
      </div>
    </div>
  )
}
