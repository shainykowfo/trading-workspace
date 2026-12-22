import { LANG, LOCALE, setLang, tr } from '../lib/i18n'
import { useLiveQuery } from 'dexie-react-hooks'
import { askConfirm } from '../components/confirm'
import { useState, type ReactNode } from 'react'
import { Button, Field, inputCls } from '../components/ui'
import { db } from '../lib/db'
import { downloadZip } from '../lib/exportZip'
import { importZip } from '../lib/importZip'
import { BACKUP_STATE, isApp, type BackupState } from '../lib/backup'
import { saveSettings, settings } from '../lib/settings'
import { journalsOf, tradingAge, TRADING_SINCE } from '../lib/workspace'
import { randomHex } from '../lib/ids'
import { profile } from '../lib/profile'
import { checkConfig, getState, setConfig, syncNow, type SyncConfig } from '../lib/sync'
import { useSyncInfo } from '../lib/useSyncInfo'
import { openConfig } from '../lib/transfer'
import { getZoom, setZoom, ZOOMS } from '../lib/zoom'
import { checkUpdate, installUpdate, useUpdate } from '../lib/updates'

const DATA_REPO = profile.dataRepo

function Section({ title, hint, children }: { title: string; hint?: ReactNode; children: ReactNode }) {
  return (
    <section className="card space-y-4 px-6 py-5">
      <div>
        <h2 className="text-[15px] font-medium">{title}</h2>
        {hint ? <p className="mt-1 text-sm text-mute">{hint}</p> : null}
      </div>
      {children}
    </section>
  )
}

export function SettingsView() {
  return (
    <div className="space-y-4 md:space-y-5">
      <header className="flex min-h-9 flex-wrap items-center gap-4 text-[15px]">
        <h1 className="font-medium tracking-normal">{tr('Настройки')}</h1>
        {TRADING_SINCE ? <span className="text-faint">{tr('В трейдинге ')}{tradingAge(TRADING_SINCE, new Date()).text}</span> : null}
      </header>
      <div className="grid items-start gap-4 lg:grid-cols-2">
        <div className="space-y-4">
          <AppearancePanel />
          <JournalsPanel />
          {/* Синк через токен нужен только веб-версии (телефон); приложение бэкапится само через git. */}
          {isApp() ? null : <SyncPanel />}
        </div>
        <div className="space-y-4">
          <DataPanel />
          <UpdatePanel />
          <TagsEditor />
        </div>
      </div>
    </div>
  )
}

// ---------- обновления ----------

function UpdatePanel() {
  const u = useUpdate()
  const [msg, setMsg] = useState('')
  if (!u?.enabled) return null
  const busy = u.state === 'checking' || u.state === 'downloading'
  const line = {
    idle: tr('Версия {0}', u.current),
    checking: tr('Проверяю…'),
    latest: tr('Версия {0} — последняя', u.current),
    downloading: tr('Скачиваю {0}…', u.version),
    ready: tr('Версия {0} готова: встанет при выходе', u.version),
    error: tr('Не удалось проверить: {0}', u.error),
  }[u.state]
  return (
    <Section title={tr('Обновления')} hint={tr('Новые версии скачиваются с GitHub сами. Записи журнала не меняются.')}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="min-w-0 text-sm break-words text-mute" aria-live="polite">
          {msg || line}
        </p>
        {u.state === 'ready' ? (
          <Button kind="primary" onClick={() => void installUpdate().catch((e) => setMsg(String(e)))}>
            {tr('Перезапустить')}
          </Button>
        ) : (
          <Button disabled={busy} onClick={() => void checkUpdate()}>
            {tr('Проверить')}
          </Button>
        )}
      </div>
    </Section>
  )
}

// ---------- синк ----------

const ago = (iso: string | null) => {
  if (!iso) return tr('ещё не было')
  const min = Math.round((Date.now() - Date.parse(iso)) / 60_000)
  return min < 1 ? tr('только что') : min < 60 ? tr('{0} мин назад', min) : new Date(iso).toLocaleString(LOCALE, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
}

function SyncPanel() {
  const info = useSyncInfo()
  const [form, setForm] = useState<SyncConfig & { expires: string }>({ token: '', repo: DATA_REPO, branch: 'main', expires: '' })
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<string | null>(null)
  if (!info) return null
  const { cfg, state, pending } = info

  const connect = async () => {
    setBusy(true)
    setMsg(null)
    try {
      const next = { token: form.token.trim(), repo: form.repo.trim(), branch: form.branch.trim() || 'main', expiresAt: form.expires || undefined }
      await checkConfig(next)
      await setConfig(next)
      const r = await syncNow()
      setMsg(tr('Подключено. Получено {0}, отправлено {1}.', r?.pulled ?? 0, r?.pushed ?? 0))
      setForm({ ...form, token: '' })
    } catch (e) {
      setMsg(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }
  const now = async () => {
    setBusy(true)
    setMsg(null)
    try {
      const r = await syncNow()
      setMsg(r ? tr('Готово: получено {0}, отправлено {1}{2}.', r.pulled, r.pushed, r.conflicts ? tr(', расхождений {0}', r.conflicts) : '') : tr('Нет сети — синк пройдёт, когда она появится.'))
    } catch (e) {
      setMsg(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }

  const expiresAt = (cfg as (SyncConfig & { expiresAt?: string }) | null)?.expiresAt
  const daysLeft = expiresAt ? Math.ceil((Date.parse(expiresAt) - Date.now()) / 86_400_000) : null

  if (!cfg)
    return (
      <Section
        title={tr('Синк между устройствами')}
        hint={
          <>
            {tr('Данные хранятся в приватном репо GitHub. Нужен fine-grained token с доступом только к ')}<span className="text-fg">{DATA_REPO || tr('вашему репо с данными')}</span>{tr(', право Contents: Read and write.')}{' '}
            <a className="text-fg underline decoration-control underline-offset-4 hover:decoration-fg" href="https://github.com/settings/personal-access-tokens/new" target="_blank" rel="noreferrer">
              {tr('Создать токен')}
            </a>
          </>
        }
      >
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault()
            void connect()
          }}
        >
          <Field label={tr('Токен')}>
            <input type="password" autoComplete="off" className={inputCls} value={form.token} placeholder="github_pat_…" onChange={(e) => setForm({ ...form, token: e.target.value })} />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label={tr('Репо')}>
              <input className={inputCls} value={form.repo} onChange={(e) => setForm({ ...form, repo: e.target.value })} />
            </Field>
            <Field label={tr('Токен истекает')} hint={tr('Напомню за 14 дней')}>
              <input type="date" className={inputCls} value={form.expires} onChange={(e) => setForm({ ...form, expires: e.target.value })} />
            </Field>
          </div>
          <div className="flex items-center justify-between gap-3">
            <p className="text-sm text-mute" aria-live="polite">
              {msg}
            </p>
            <Button kind="primary" type="submit" disabled={busy || !form.token.trim()}>
              {busy ? tr('Проверяю…') : tr('Подключить')}
            </Button>
          </div>
        </form>
      </Section>
    )

  return (
    <Section title={tr('Синк между устройствами')} hint={<>{tr('Репо ')}<span className="text-fg">{cfg.repo}</span>{tr(', ветка ')}{cfg.branch}{tr('. Синк идёт сам: при открытии, через 2 с после сохранения и раз в 5 минут.')}</>}>
      <dl className="grid grid-cols-2 gap-3 text-sm">
        <div>
          <dt className="text-xs text-faint">{tr('Последний синк')}</dt>
          <dd className="mt-1">{ago(state.lastAt)}</dd>
        </div>
        <div>
          <dt className="text-xs text-faint">{tr('Не отправлено')}</dt>
          <dd className={`num mt-1 ${pending ? 'text-warn' : ''}`}>{pending}</dd>
        </div>
      </dl>
      {state.lastError ? <p className="rounded-[10px] border border-loss/40 bg-loss/10 px-3 py-2 text-sm text-loss">{state.lastError}</p> : null}
      {daysLeft !== null && daysLeft <= 14 ? (
        <p className="rounded-[10px] border border-warn/40 bg-warn/10 px-3 py-2 text-sm text-warn">
          {daysLeft <= 0 ? tr('Токен истёк') : tr('Токен истекает через {0} дн.', daysLeft)}{tr(' — создайте новый и подключите заново.')}
        </p>
      ) : null}
      {state.conflicts.length ? <Conflicts n={state.conflicts.length} /> : null}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-mute" aria-live="polite">
          {msg}
        </p>
        <div className="flex gap-2">
          <Button kind="danger" onClick={async () => (await askConfirm(tr('Отключить синк на этом устройстве? Данные останутся и здесь, и в репо.'), tr('Отключить'))) && void setConfig(null)}>
            {tr('Отключить')}
          </Button>
          <Button kind="primary" onClick={now} disabled={busy}>
            {busy ? tr('Синк…') : tr('Синк сейчас')}
          </Button>
        </div>
      </div>
    </Section>
  )
}

function Conflicts({ n }: { n: number }) {
  const clear = async () => {
    const s = await getState()
    await db.meta.put({ key: 'sync.state', value: { ...s, conflicts: [] } })
  }
  return (
    <div className="flex items-center justify-between gap-3 rounded-[10px] border border-warn/40 bg-warn/10 px-3 py-2 text-sm text-warn">
      <span>
        {tr('Было расхождение (')}{n}{tr('): одну запись правили на двух устройствах. Осталась поздняя версия, ранняя сохранена здесь и в истории репо.')}
      </span>
      <button type="button" onClick={clear} className="shrink-0 text-xs underline">
        {tr('Понятно')}
      </button>
    </div>
  )
}

export function LinkRoute({ code }: { code: string }) {
  const [pin, setPin] = useState('')
  const [msg, setMsg] = useState<string | null>(null)
  const standalone = matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true
  const isIos = /iPhone|iPad/.test(navigator.userAgent)
  const accept = async () => {
    try {
      const cfg = await openConfig(code, pin)
      await checkConfig(cfg)
      await setConfig(cfg)
      await syncNow()
      location.hash = '#/'
    } catch (e) {
      setMsg(e instanceof Error ? e.message : String(e))
    }
  }
  return (
    <div className="mx-auto max-w-md space-y-4">
      <h1 className="text-[22px] leading-tight font-medium tracking-[-0.02em]">{tr('Подключить синк')}</h1>
      {isIos && !standalone ? (
        <p className="card px-5 py-4 text-sm text-mute">
          {tr('Вы в Safari. Подключение здесь не попадёт в приложение с иконки. Скопируйте код, откройте NYM с экрана «Домой» → Настройки → «Вставить код».')}
          <span className="mt-3 block">
            <Button onClick={() => void navigator.clipboard.writeText(code)}>{tr('Скопировать код')}</Button>
          </span>
        </p>
      ) : null}
      <div className="card flex items-end gap-3 px-5 py-4">
        <Field label={tr('PIN с ноутбука')}>
          <input inputMode="numeric" autoFocus className={`${inputCls} num w-36`} value={pin} maxLength={6} onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))} />
        </Field>
        <Button kind="primary" onClick={accept} disabled={pin.length !== 6}>
          {tr('Подключить')}
        </Button>
      </div>
      {msg ? <p className="text-sm text-loss">{msg}</p> : null}
    </div>
  )
}

// ---------- правила ----------

const list = (s: string) =>
  s
    .split(/[,\n]/)
    .map((x) => x.trim())
    .filter(Boolean)

/** Теги для формы сделки: Setup, ошибки, нарушения. Остальные правила — на страницах Setup и Risk Management. */
function TagsEditor() {
  const s = settings
  const [d, setD] = useState({
    setup: s.tags.setup.join(', '),
    mistakes: s.tags.mistakes.join(', '),
    violations: s.tags.violations.join(', '),
    keyLevel: (s.tags.keyLevel ?? []).join(', '),
    trigger: (s.tags.trigger ?? []).join(', '),
    target: (s.tags.target ?? []).join(', '),
  })
  const [msg, setMsg] = useState('')
  const save = async () => {
    await saveSettings({ ...s, tags: { ...s.tags, setup: list(d.setup), mistakes: list(d.mistakes), violations: list(d.violations), keyLevel: list(d.keyLevel), trigger: list(d.trigger), target: list(d.target) } })
    setMsg(tr('Сохранено.'))
  }
  const tag = (k: keyof typeof d, label: string) => (
    <Field label={label} hint={tr('Через запятую')}>
      <textarea rows={2} className={`${inputCls} py-2.5 text-sm`} value={d[k]} onChange={(e) => setD({ ...d, [k]: e.target.value })} />
    </Field>
  )
  return (
    <Section title={tr('Теги сделок')} hint={tr('Варианты в форме сделки и разрезы в Итогах.')}>
      {tag('setup', 'Setup')}
      {tag('mistakes', tr('Ошибки'))}
      {tag('violations', tr('Нарушения'))}
      {tag('keyLevel', tr('Key Level (бэктест)'))}
      {tag('trigger', tr('Trigger (бэктест)'))}
      {tag('target', tr('Target (бэктест)'))}
      <div className="flex items-center justify-end gap-3">
        {msg ? <span className="text-sm text-mute">{msg}</span> : null}
        <Button kind="primary" onClick={save}>
          {tr('Сохранить теги')}
        </Button>
      </div>
    </Section>
  )
}

// ---------- вид ----------

function AppearancePanel() {
  const [z, setZ] = useState(getZoom)
  return (
    <Section title={tr('Вид')} hint={tr('Размер интерфейса. Запоминается на этом устройстве.')}>
      <div className="inline-flex gap-1 rounded-[12px] border border-white/[0.08] bg-white/[0.02] p-1">
        {ZOOMS.map((v) => (
          <button
            key={v}
            type="button"
            onClick={() => {
              setZoom(v)
              setZ(v)
            }}
            className={`num min-h-9 rounded-[9px] px-4 text-sm font-medium transition-colors ${z === v ? 'bg-white/[0.09] text-fg' : 'text-mute hover:text-fg'}`}
          >
            {Math.round(v * 100)}%
          </button>
        ))}
      </div>
      <div>
        <span className="mb-1.5 block text-sm text-mute">{tr('Язык')}</span>
        <div className="inline-flex gap-1 rounded-[12px] border border-white/[0.08] bg-white/[0.02] p-1">
          {([['en', 'English'], ['ru', 'Русский']] as const).map(([id, name]) => (
            <button
              key={id}
              type="button"
              aria-pressed={LANG === id}
              onClick={() => setLang(id)}
              className={`min-h-9 rounded-[9px] px-4 text-sm font-medium transition-colors ${LANG === id ? 'bg-white/[0.09] text-fg' : 'text-mute hover:text-fg'}`}
            >
              {name}
            </button>
          ))}
        </div>
      </div>
    </Section>
  )
}

// ---------- журналы ----------

function JournalsPanel() {
  const [list, setList] = useState(() => journalsOf(settings))
  const [msg, setMsg] = useState('')
  const save = async () => {
    const clean = list.map((j) => ({ ...j, name: j.name.trim() })).filter((j) => j.name)
    await saveSettings({ ...settings, journals: clean })
    setList(clean)
    setMsg(tr('Сохранено.'))
  }
  return (
    <Section title={tr('Журналы')} hint={tr('У каждого журнала своя лента, итоги и календарь. Старые и демо-сделки — в первом (Live).')}>
      <div className="space-y-2">
        {list.map((j, i) => (
          <input
            key={j.id}
            className={inputCls}
            value={j.name}
            aria-label={tr('Название журнала {0}', i + 1)}
            onChange={(e) => setList((xs) => xs.map((x) => (x.id === j.id ? { ...x, name: e.target.value } : x)))}
          />
        ))}
      </div>
      <div className="flex flex-wrap justify-between gap-2">
        <Button onClick={() => setList((xs) => [...xs, { id: `j-${randomHex()}`, name: tr('Новый журнал') }])}>{tr('+ Журнал')}</Button>
        <Button kind="primary" onClick={save}>
          {tr('Сохранить журналы')}
        </Button>
      </div>
      {msg ? <p role="status" className="text-sm text-mute">{msg}</p> : null}
    </Section>
  )
}

// ---------- данные ----------

function BackupLine() {
  const s = useLiveQuery(() => db.meta.get(BACKUP_STATE))?.value as BackupState | undefined
  if (!isApp()) return null
  const at = s?.lastAt ? new Date(s.lastAt).toLocaleString(LOCALE, { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : null
  return (
    <p className="text-sm text-mute">
      {tr('Автобэкап в GitHub:')}{' '}
      {s?.error ? <span className="text-loss">{tr('ошибка — ')}{s.error}</span> : at ? `${at}${s?.pushed ? '' : tr(', ждёт отправки')}` : tr('ещё не было')} ·{' '}
      <a href="#/history" className="underline underline-offset-2 hover:text-fg">
        {tr('История версий')}
      </a>
    </p>
  )
}

function DataPanel() {
  const deviceId = useLiveQuery(() => db.meta.get('deviceId'))
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState('')
  const load = async (f: File | undefined) => {
    if (!f) return
    setBusy(true)
    try {
      const r = await importZip(new Uint8Array(await f.arrayBuffer()))
      setMsg(tr('Загружено: записей {0}, скринов {1}, пропущено {2}.', r.records, r.shots, r.skipped))
    } catch {
      setMsg(tr('Не удалось прочитать ZIP.'))
    }
    setBusy(false)
  }
  return (
    <Section title={tr('Данные')} hint={tr('ZIP — вся база в раскладке data-репо: сделки JSON, дни Markdown, скриншоты WebP.')}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <span className="num text-xs text-faint">{tr('Устройство ')}{String(deviceId?.value ?? '…')}</span>
        <Button
          onClick={async () => {
            setBusy(true)
            setMsg('')
            try {
              const path = await downloadZip()
              if (path) setMsg(tr('Сохранено: {0}', path))
            } catch (e) {
              setMsg(tr('Не удалось сохранить ZIP: {0}', e instanceof Error ? e.message : String(e)))
            }
            setBusy(false)
          }}
          disabled={busy}
        >
          {busy ? tr('Собираю…') : tr('Скачать ZIP')}
        </Button>
      </div>
      <BackupLine />
      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line pt-4">
        <p className="max-w-[34ch] text-xs text-faint">{tr('Загрузить ZIP — добавляет записи и скрины из архива; более новые записи не меняются.')}</p>
        <label className={`inline-flex min-h-10 cursor-pointer items-center rounded-[10px] px-4 text-sm font-medium text-fg transition-colors hover:bg-raised ${busy ? 'pointer-events-none opacity-50' : ''}`}>
          {tr('Загрузить ZIP')}
          <input type="file" accept=".zip,application/zip" className="sr-only" disabled={busy} onChange={(e) => void load(e.target.files?.[0])} />
        </label>
      </div>
      {msg ? (
        <p role="status" className="text-sm">
          {msg}
        </p>
      ) : null}
    </Section>
  )
}
