import { tr } from '../lib/i18n'
import { useLiveQuery } from 'dexie-react-hooks'
import { askConfirm } from '../components/confirm'
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { ShotPicker } from '../components/shots'
import { Button, Chips, Empty, Field, Group, Segmented, inputCls } from '../components/ui'
import { db } from '../lib/db'
import { centsToInput, computeR, fmtR, parseUsd, usd } from '../lib/format'
import { draftsFromShots, saveTrade, type DraftShot, type TradeInput } from '../lib/repo'
import { MOD } from '../lib/keys'
import { back } from '../lib/route'
import { getLastAccountId, setLastAccountId } from '../lib/accounts'
import { settings as CURRENT } from '../lib/settings'
import { isOutsideWindow, nyParts, nyToUtc, todayNy } from '../lib/time'
import { getCurrentJournal, journalOf } from '../lib/workspace'
import { marketOf } from '../lib/metrics'
import type { Grade, Outcome, Side, Trade } from '../types'

const S = CURRENT

interface Form {
  side: Side | null
  symbol: string
  date: string
  entry: string
  exit: string
  outcome: Outcome | null
  pnl: string
  risk: string
  /** null — R считается сам */
  rText: string | null
  grade: Grade | null
  emotion: string | null
  acceptedLoss: boolean | null
  followedRules: boolean | null
  violations: string[]
  setup: string[]
  mistakes: string[]
  notes: string
  reflection: Record<string, string>
  toReview: boolean
  archived: boolean
  accountId: string | null
  checklist: string[]
  keyLevel: string[]
  trigger: string[]
  target: string[]
  /** Плановый RR, текстом из поля. */
  rr: string
  flags: string[]
}

type TagKey = 'violations' | 'setup' | 'mistakes' | 'keyLevel' | 'trigger' | 'target'

/** Бэктест идёт по дням истории: новая сделка берёт дату прошлой. */
const BT_DATE = 'tj.btDate'
/** Бэктест идёт сериями по одному рынку: новая сделка берёт инструмент прошлой. */
const BT_SYMBOL = 'tj.btSymbol'

function emptyForm(bt = false): Form {
  return {
    side: null,
    symbol: (bt && localStorage.getItem(BT_SYMBOL)) || 'NQ',
    date: (bt && localStorage.getItem(BT_DATE)) || todayNy(),
    entry: '',
    exit: '',
    outcome: null,
    pnl: '',
    risk: '',
    rText: null,
    grade: null,
    emotion: null,
    acceptedLoss: null,
    followedRules: null,
    violations: [],
    setup: [],
    mistakes: [],
    notes: '',
    checklist: [],
    reflection: {},
    toReview: !bt,
    archived: false,
    accountId: null,
    keyLevel: [],
    trigger: [],
    target: [],
    rr: '',
    flags: [],
  }
}

function formFromTrade(t: Trade): Form {
  const e = nyParts(t.entryAt)
  return {
    side: t.side,
    symbol: t.symbol,
    date: e.date,
    entry: e.time,
    exit: nyParts(t.exitAt).time,
    outcome: t.outcome,
    pnl: t.outcome === 'be' ? (t.pnlCents ? (t.pnlCents / 100).toString() : '') : centsToInput(t.pnlCents),
    risk: centsToInput(t.riskCents),
    // Журнал в R: R сделки всегда в поле (P&L в $ не вводится, из него R не посчитать).
    rText: t.r !== null ? String(t.r) : null,
    grade: t.grade,
    emotion: t.emotion,
    acceptedLoss: t.acceptedLoss,
    followedRules: t.followedRules,
    violations: t.violations,
    setup: t.setup,
    mistakes: t.mistakes,
    checklist: t.checklist ?? [],
    notes: t.notes,
    reflection: t.reflection,
    toReview: t.toReview,
    archived: t.archived,
    accountId: t.accountId ?? null,
    keyLevel: t.keyLevel ?? [],
    trigger: t.trigger ?? [],
    target: t.target ?? [],
    rr: t.rr != null ? String(t.rr) : '',
    flags: t.flags ?? [],
  }
}

interface Derived {
  /** Исход: выбранный или по знаку R, если вписан только R. */
  outcome: Outcome | null
  pnlCents: number | null
  riskCents: number | null
  r: number | null
  rr: number | null
  entryAt: string | null
  exitAt: string | null
  outside: boolean
  problems: string[][]
}

function derive(f: Form, shots: number, bt = false): Derived {
  const typedR = f.rText !== null && f.rText.trim() !== '' ? Number(f.rText.replace(',', '.').replace('−', '-')) : null
  const manualR = typedR !== null && Number.isFinite(typedR) ? typedR : null
  // Журнал в R: исход можно не выбирать — он берётся по знаку R.
  const outcome: Outcome | null = f.outcome ?? (manualR === null ? null : manualR > 0 ? 'win' : manualR < 0 ? 'loss' : 'be')
  const rrIn = f.rr.trim() === '' ? null : Number(f.rr.replace(',', '.'))
  const rr = rrIn !== null && Number.isFinite(rrIn) && rrIn > 0 ? rrIn : null
  // R без ручного ввода: тейк = RR, стоп = −1, BE = 0 (как в Notion: «стоп −1, BE 0, TP = RR»).
  const autoR = manualR !== null || !f.outcome ? null : f.outcome === 'loss' ? -1 : f.outcome === 'be' ? 0 : rr
  // P&L в $ необязателен, если вписан R: тогда $ = 0 (как у импорта из Notion).
  const raw = f.pnl.trim() === '' && (outcome === 'be' || manualR !== null || autoR !== null) ? 0 : parseUsd(f.pnl)
  const pnlCents =
    raw === null || !outcome ? null : outcome === 'win' ? Math.abs(raw) : outcome === 'loss' ? -Math.abs(raw) : raw
  const riskCents = f.risk.trim() === '' ? null : parseUsd(f.risk)
  // Знак R ставится по исходу, как у P&L: «1» при убытке — это −1 R.
  const signedR = manualR === null ? null : outcome === 'win' ? Math.abs(manualR) : outcome === 'loss' ? -Math.abs(manualR) : manualR
  const r = signedR !== null ? signedR : autoR !== null ? autoR : pnlCents === null ? null : computeR(pnlCents, riskCents)
  const timeOk = (t: string) => /^\d{2}:\d{2}$/.test(t)
  const entryAt = f.date && timeOk(f.entry) ? nyToUtc(f.date, f.entry) : null
  // Время выхода не вводится (видно на скрине): у новой сделки выход = вход, у старой — как было.
  const exitAt = f.date && timeOk(f.exit) && entryAt && nyToUtc(f.date, f.exit) >= entryAt ? nyToUtc(f.date, f.exit) : entryAt

  const p0: string[] = []
  if (!f.side) p0.push(tr('направление'))
  if (!entryAt) p0.push(tr('время входа'))
  if (typedR !== null && manualR === null) p0.push(tr('R числом'))
  if (!outcome) p0.push(tr('исход или R'))
  if (rrIn !== null && rr === null) p0.push(tr('RR числом больше 0'))
  if (outcome && r === null) p0.push(bt ? tr('RR (для тейка) или R') : 'R')
  // Бэктест — быстрый ввод: без «по правилам» и без обязательного скрина.
  const p1: string[] = []
  if (f.followedRules === null && !bt) p1.push(tr('по правилам или нет'))
  const p2: string[] = shots || bt ? [] : [tr('хотя бы 1 скриншот')]
  return {
    outcome,
    pnlCents,
    riskCents,
    r,
    rr,
    entryAt,
    exitAt,
    outside: entryAt ? isOutsideWindow(entryAt, S.window) : false,
    problems: [p0, p1, p2, [], []],
  }
}

export function TradeWizardRoute({ id }: { id?: string }) {
  const trade = useLiveQuery(() => (id ? db.trades.get(id) : undefined), [id])
  if (id && trade === undefined) return null
  if (id && (!trade || trade.deletedAt)) return <Empty>{tr('Сделка не найдена.')}</Empty>
  return <TradeWizard key={id ?? 'new'} initial={trade} />
}

function TradeWizard({ initial }: { initial?: Trade }) {
  // Любой журнал, кроме Live, — бэктест: короткая форма и «Сохранить и следующая».
  const bt = (initial ? journalOf(initial) : getCurrentJournal()) !== 'live'
  const [form, setForm] = useState<Form>(() => (initial ? formFromTrade(initial) : emptyForm(bt)))
  const [added, setAdded] = useState(0)
  const [drafts, setDrafts] = useState<DraftShot[]>(() => (initial ? draftsFromShots(initial.shots) : []))
  const [saving, setSaving] = useState(false)
  const [showProblems, setShowProblems] = useState(false)
  const d = useMemo(() => derive(form, drafts.length, bt), [form, drafts.length, bt])

  // Новая сделка — аккаунт последней сделки.
  useEffect(() => {
    if (!initial) void getLastAccountId().then((id) => id && setForm((f) => (f.accountId === null ? { ...f, accountId: id } : f)))
  }, [initial])

  const set = <K extends keyof Form>(k: K, v: Form[K]) => setForm((f) => ({ ...f, [k]: v }))
  const toggle = (k: TagKey, v: string) =>
    setForm((f) => ({ ...f, [k]: f[k].includes(v) ? f[k].filter((x) => x !== v) : [...f[k], v] }))

  const allProblems = d.problems.flat()

  const save = async (next = false) => {
    if (allProblems.length) {
      setShowProblems(true)
      window.scrollTo({ top: 0, behavior: 'smooth' })
      return
    }
    setSaving(true)
    const input: TradeInput = {
      symbol: form.symbol,
      side: form.side!,
      entryAt: d.entryAt!,
      exitAt: d.exitAt!,
      outcome: d.outcome!,
      pnlCents: d.pnlCents!,
      riskCents: d.riskCents,
      r: d.r,
      rManual: form.rText !== null && form.rText.trim() !== '',
      grade: form.grade,
      emotion: form.emotion,
      acceptedLoss: d.outcome === 'loss' ? form.acceptedLoss : null,
      followedRules: form.followedRules ?? true,
      violations: form.followedRules ? [] : form.violations,
      outsideWindow: d.outside,
      setup: form.setup,
      mistakes: form.mistakes,
      notes: form.notes.trim(),
      reflection: Object.fromEntries(Object.entries(form.reflection).filter(([, v]) => v.trim())),
      toReview: form.toReview,
      archived: form.archived,
      accountId: form.accountId,
      keyLevel: form.keyLevel,
      trigger: form.trigger,
      target: form.target,
      rr: d.rr,
      flags: form.flags,
      // Старая сделка без чек-листа остаётся без поля, пока в нём ничего не отмечено.
      ...(!initial || initial.checklist !== undefined || form.checklist.length ? { checklist: form.checklist } : {}),
    }
    const id = await saveTrade(input, drafts, initial?.id)
    await setLastAccountId(form.accountId)
    if (bt) {
      localStorage.setItem(BT_DATE, form.date)
      localStorage.setItem(BT_SYMBOL, form.symbol)
    }
    if (next) {
      // Следующая сделка бэктеста: дата та же, остальное с нуля, курсор во время входа.
      setForm({ ...emptyForm(true), date: form.date, symbol: form.symbol, accountId: form.accountId })
      setDrafts([])
      setShowProblems(false)
      setSaving(false)
      setAdded((n) => n + 1)
      window.scrollTo({ top: 0 })
      setTimeout(() => document.getElementById('trade-entry')?.focus(), 0)
      return
    }
    window.location.replace(`#/trade/${id}`)
  }

  const dirty = !saving && (initial ? true : Boolean(form.side || form.entry || form.pnl || form.rr || drafts.length))
  // Перезагрузка или закрытие вкладки с несохранённой сделкой — браузер переспросит.
  useEffect(() => {
    if (!dirty) return
    const warn = (e: BeforeUnloadEvent) => e.preventDefault()
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [dirty])

  const close = async () => {
    if (dirty && !(await askConfirm(tr('Закрыть без сохранения? Введённое пропадёт.'), tr('Закрыть')))) return
    back()
  }

  const pnlTone = d.pnlCents === null ? 'text-faint' : d.pnlCents > 0 ? 'text-gain' : d.pnlCents < 0 ? 'text-loss' : 'text-mute'
  const rTone = d.r === null ? 'text-faint' : d.r > 0 ? 'text-gain' : d.r < 0 ? 'text-loss' : 'text-mute'

  // Ctrl/⌘+Enter — сохранить (в новом бэктесте — сохранить и сразу следующая), Esc — закрыть.
  const keys = useRef({ save: () => save(bt && !initial), close })
  keys.current = { save: () => save(bt && !initial), close }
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
    <div className="sheet-in min-h-[calc(100dvh-var(--tb))]">
      <header className="sticky top-[var(--tb)] z-10 border-b border-white/[0.06] bg-ink/85 backdrop-blur-md">
        <div className="mx-auto flex max-w-[1120px] items-center gap-4 px-4 py-3 md:px-8">
          <button type="button" onClick={close} className="-ml-2 min-h-10 rounded-[10px] px-2 text-sm text-mute hover:text-fg" title={tr('Закрыть (Esc)')} aria-label={tr('Закрыть')}>
            {tr('← Закрыть')}
          </button>
          <h1 className="text-[15px] font-medium">{initial ? tr('Правка сделки') : bt ? tr('Сделка бэктеста') : tr('Новая сделка')}</h1>
          {added ? <span className="num text-xs text-gain">+{added}{tr(' сохранено')}</span> : null}
          <div className="flex-1" />
          <div className="flex items-baseline gap-3" aria-live="polite">
            <span className={`num text-lg ${rTone}`}>{d.r === null ? '—' : fmtR(d.r)}</span>
            {d.pnlCents ? <span className={`num text-sm ${pnlTone}`}>{usd(d.pnlCents, true)}</span> : null}
          </div>
          {bt && !initial ? (
            <>
              <Button onClick={() => save(false)} disabled={saving}>
                {tr('Сохранить')}
              </Button>
              <Button onClick={() => save(true)} kind="primary" disabled={saving}>
                {saving ? tr('Сохраняю…') : tr('Сохранить и следующая')}
                <kbd className="ml-2 hidden font-num text-[11px] font-normal opacity-60 md:inline">{MOD} ↵</kbd>
              </Button>
            </>
          ) : (
            <Button onClick={() => save(false)} kind="primary" disabled={saving}>
              {saving ? tr('Сохраняю…') : tr('Сохранить')}
              <kbd className="ml-2 hidden font-num text-[11px] font-normal opacity-60 md:inline">{MOD} ↵</kbd>
            </Button>
          )}
        </div>
      </header>

      <main className="mx-auto grid max-w-[1120px] gap-5 px-4 py-6 md:px-8 lg:grid-cols-[minmax(0,1fr)_380px]">
        <div className="space-y-5">
          {showProblems && allProblems.length ? (
            <p role="alert" className="rounded-[10px] border border-loss/40 bg-loss/10 px-4 py-2.5 text-sm text-loss">
              {tr('Не хватает: ')}{allProblems.join(', ')}.
            </p>
          ) : null}
          <Panel title={tr('Сделка')}>
            <StepTrade form={form} set={set} d={d} bt={bt} />
          </Panel>
          {bt ? (
            <Panel title={tr('Причины входа')}>
              <StepReasons form={form} toggle={toggle} />
            </Panel>
          ) : null}
          {bt ? (
            <Panel title={tr('Заметки')}>
              <Notes form={form} set={set} />
            </Panel>
          ) : (
            <>
              <Panel title={tr('Правила')}>
                <StepGrade form={{ ...form, outcome: d.outcome }} set={set} toggle={toggle} />
              </Panel>
              <Panel title={tr('Setup, ошибки, заметки')}>
                <StepTags form={form} set={set} toggle={toggle} />
              </Panel>
            </>
          )}
        </div>
        <div className="space-y-5">
          <Panel title={tr('Скриншоты и ссылки')} bad={showProblems && d.problems[2].length > 0}>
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

type SetFn = <K extends keyof Form>(k: K, v: Form[K]) => void
type ToggleFn = (k: TagKey, v: string) => void

function StepTrade({ form, set, d, bt }: { form: Form; set: SetFn; d: Derived; bt: boolean }) {
  return (
    <>
      <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,2fr)] gap-3">
      <Segmented
        label="Instrument"
        value={marketOf(form)}
        onChange={(v) => set('symbol', v)}
        options={[
          { value: 'NQ', label: 'NQ' },
          { value: 'ES', label: 'ES' },
        ]}
      />
      <Segmented
        label={tr('Направление')}
        value={form.side}
        onChange={(v) => set('side', v)}
        options={[
          { value: 'long', label: 'Long', tone: 'gain' },
          { value: 'short', label: 'Short', tone: 'loss' },
        ]}
      />
      </div>
      <div className="grid grid-cols-2 gap-3">
        <Field label={tr('Дата (NY)')}>
          <input type="date" className={inputCls} value={form.date} onChange={(e) => set('date', e.target.value)} />
        </Field>
        <Field label={tr('Вход, NY')}>
          <input id="trade-entry" type="time" className={inputCls} value={form.entry} onChange={(e) => set('entry', e.target.value)} />
        </Field>
      </div>
      {d.outside ? (
        <p className="rounded-[10px] border border-warn/40 px-3 py-2 text-sm text-warn">
          {tr('Вход вне окна ')}{S.window.start}–{S.window.end}{tr('. Сделка получит отметку «вне окна».')}
        </p>
      ) : null}
      <Group title={tr('Исход')}>
        <Segmented
          label={tr('Исход')}
          value={form.outcome}
          onChange={(v) => set('outcome', v)}
          options={[
            { value: 'win', label: bt ? tr('Тейк') : tr('Профит'), tone: 'gain' },
            { value: 'loss', label: bt ? tr('Стоп') : tr('Убыток'), tone: 'loss' },
            { value: 'be', label: 'BE', tone: 'be' },
          ]}
        />
      </Group>
      <div className="grid grid-cols-2 gap-3">
        <Field label={tr('RR до цели')} hint={tr('Тейк = RR, стоп = −1, BE = 0')}>
          <input inputMode="decimal" className={`${inputCls} num`} value={form.rr} placeholder="2.5" onChange={(e) => set('rr', e.target.value)} />
        </Field>
        <Field label={tr('Результат, R')} hint={tr('Пусто — по исходу и RR')}>
          <input
            inputMode="decimal"
            className={`${inputCls} num`}
            value={form.rText ?? ''}
            placeholder={d.r === null ? '—' : String(d.r)}
            onChange={(e) => set('rText', e.target.value === '' ? null : e.target.value)}
          />
        </Field>
      </div>
      {!form.outcome && d.outcome ? (
        <p className="text-sm text-faint">{tr('Исход по R: ')}{d.outcome === 'win' ? tr('профит') : d.outcome === 'loss' ? tr('убыток') : 'BE'}</p>
      ) : null}
    </>
  )
}

function StepGrade({ form, set, toggle }: { form: Form; set: SetFn; toggle: ToggleFn }) {
  return (
    <>
      <Group title={tr('Сделка по правилам?')}>
        <Segmented
          label={tr('По правилам')}
          value={form.followedRules === null ? null : form.followedRules ? 'yes' : 'no'}
          onChange={(v) => set('followedRules', v === 'yes')}
          options={[
            { value: 'yes', label: tr('Да'), tone: 'gain' },
            { value: 'no', label: tr('Нет'), tone: 'loss' },
          ]}
        />
      </Group>
      {form.followedRules === false ? (
        <Group title={tr('Что нарушено')}>
          <Chips label={tr('Нарушения')} options={S.tags.violations} selected={form.violations} onToggle={(v) => toggle('violations', v)} />
        </Group>
      ) : null}
    </>
  )
}

/** Key Level / Trigger / Target — как селекты в Notion «Backtest my System». */
function StepReasons({ form, toggle }: { form: Form; toggle: ToggleFn }) {
  const rows: [TagKey & ('keyLevel' | 'trigger' | 'target'), string][] = [
    ['keyLevel', tr('Key Level (вход)')],
    ['trigger', 'Trigger'],
    ['target', 'Target'],
  ]
  return (
    <>
      {rows.map(([k, title]) => (
        <Group key={k} title={title}>
          <Chips label={title} options={S.tags[k] ?? []} selected={form[k]} onToggle={(v) => toggle(k, v)} />
        </Group>
      ))}
    </>
  )
}

function Notes({ form, set }: { form: Form; set: SetFn }) {
  return (
    <textarea
      autoComplete="off"
      rows={3}
      aria-label={tr('Заметки')}
      className={`${inputCls} py-2.5`}
      value={form.notes}
      placeholder={tr('Необязательно')}
      onChange={(e) => set('notes', e.target.value)}
    />
  )
}

function StepTags({ form, set, toggle }: { form: Form; set: SetFn; toggle: ToggleFn }) {
  return (
    <>
      <Group title="Setup">
        <Chips label="Setup" options={S.tags.setup} selected={form.setup} onToggle={(v) => toggle('setup', v)} />
      </Group>
      <Group title={tr('Ошибки')}>
        <Chips label={tr('Ошибки')} options={S.tags.mistakes} selected={form.mistakes} onToggle={(v) => toggle('mistakes', v)} />
      </Group>
      <Field label={tr('Заметки')}>
        <textarea autoComplete="off"
          rows={4}
          className={`${inputCls} py-2.5`}
          value={form.notes}
          placeholder={tr('Что видел, что думал, что сделал…')}
          onChange={(e) => set('notes', e.target.value)}
        />
      </Field>
      <label className="flex min-h-11 items-center gap-3 text-sm">
        <input type="checkbox" className="size-5 accent-[var(--color-accent)]" checked={form.toReview} onChange={(e) => set('toReview', e.target.checked)} />
        {tr('Отправить на разбор коучу')}
      </label>
    </>
  )
}

