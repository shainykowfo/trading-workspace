import { LOCALE, tr } from './lib/i18n'
import { createContext, lazy, Suspense, useContext, useEffect, useState } from 'react'
import { parseHash, useRoute, type Route } from './lib/route'
import { NavIcon, PlusIcon } from './components/icons'
import { TradeLog } from './views/TradeLog'
import { useSyncInfo } from './lib/useSyncInfo'
import { BACKUP_STATE, isApp, useAutoBackup, type BackupState } from './lib/backup'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from './lib/db'
import { settings } from './lib/settings'
import { importInbox } from "./lib/inbox"
import { journalsOf, setCurrentJournal, tradingAge, TRADING_SINCE, useCurrentJournal } from './lib/workspace'

const TradeWizardRoute = lazy(() => import('./views/TradeWizard').then((m) => ({ default: m.TradeWizardRoute })))
const TradeCard = lazy(() => import('./views/TradeCard').then((m) => ({ default: m.TradeCard })))
const Dashboard = lazy(() => import('./views/Dashboard').then((m) => ({ default: m.Dashboard })))
const Calendar = lazy(() => import('./views/Calendar').then((m) => ({ default: m.Calendar })))
const DayRoute = lazy(() => import('./views/DayCard').then((m) => ({ default: m.DayRoute })))
const SettingsView = lazy(() => import('./views/Settings').then((m) => ({ default: m.SettingsView })))
const LinkRoute = lazy(() => import('./views/Settings').then((m) => ({ default: m.LinkRoute })))
const ImportCsv = lazy(() => import('./views/ImportCsv').then((m) => ({ default: m.ImportCsv })))
const Replay = lazy(() => import('./views/Replay').then((m) => ({ default: m.Replay })))
const SetupPage = lazy(() => import('./views/Workspace').then((m) => ({ default: m.SetupPage })))
const RiskPage = lazy(() => import('./views/Workspace').then((m) => ({ default: m.RiskPage })))
const History = lazy(() => import('./views/History').then((m) => ({ default: m.History })))

// Разделы грузятся заранее, пока приложение простаивает: первый клик по пункту панели открывает экран сразу.
const PRELOAD = [
  () => import('./views/Dashboard'),
  () => import('./views/Calendar'),
  () => import('./views/Workspace'),
  () => import('./views/TradeCard'),
  () => import('./views/TradeWizard'),
  () => import('./views/Settings'),
  () => import('./views/History'),
  () => import('./views/Replay'),
]

type NavItem = { name: Route['name']; href: string; label: string }
const JOURNAL_VIEWS: Route['name'][] = ['log', 'dashboard', 'calendar']
const WORKSPACE_NAV: NavItem[] = [
  { name: 'setup', href: '#/setup', label: 'Setup' },
  { name: 'risk', href: '#/risk', label: 'Risk Management' },
]

const NAV: NavItem[] = [
  { name: 'log', href: '#/', label: tr('Журнал') },
  { name: 'dashboard', href: '#/dashboard', label: tr('Итоги') },
  { name: 'calendar', href: '#/calendar', label: tr('Календарь') },
  { name: 'replay', href: '#/replay', label: 'Replay' },
  { name: 'history', href: '#/history', label: tr('История') },
  { name: 'settings', href: '#/settings', label: tr('Настройки') },
]

export default function App() {
  const route = useRoute()
  useAutoBackup()
  useEffect(() => {
    const t = setTimeout(() => PRELOAD.forEach((p) => void p().catch(() => undefined)), 300)
    return () => clearTimeout(t)
  }, [])

  // Входящие: при запуске, при возврате в окно и раз в 15 с.
  useEffect(() => {
    const run = () => void importInbox().catch(() => undefined)
    run()
    const t = setInterval(run, 15_000)
    window.addEventListener("focus", run)
    return () => {
      clearInterval(t)
      window.removeEventListener("focus", run)
    }
  }, [])

  // N — новая сделка (вне полей ввода).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement
      if (e.ctrlKey || e.metaKey || e.altKey || t.closest("input, textarea, select, [contenteditable]")) return
      if (e.key === "n" || e.key === "N" || e.key === "т" || e.key === "Т") window.location.hash = "#/add"
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [])

  if (route.name === 'add' || route.name === 'edit')
    return (
      <Suspense fallback={null}>
        <TradeWizardRoute id={route.name === 'edit' ? route.id : undefined} />
      </Suspense>
    )
  return (
    <div className="min-h-[calc(100dvh-var(--tb))] md:flex">
      <SideBar route={route} />
      <div className="flex min-h-[calc(100dvh-var(--tb))] w-full min-w-0 flex-1 flex-col">
        <TopBar />
        <main className={route.name === 'replay' ? 'w-full flex-1 px-4 pt-3 pb-24 md:px-5 md:pt-4 md:pb-4' : 'mx-auto w-full max-w-[1360px] flex-1 px-4 pt-3 pb-28 md:px-14 md:pt-8 md:pb-10'}>
          <Suspense fallback={null}>
            <Screen route={route} />
          </Suspense>
        </main>
      </div>
      <BottomBar route={route} />
    </div>
  )
}

function Screen({ route }: { route: Route }) {
  switch (route.name) {
    case 'trade':
      return <TradeCard id={route.id} />
    case 'link':
      return <LinkRoute code={route.code} />
    case 'import':
      return <ImportCsv />
    case 'day':
      return <DayRoute date={route.date} />
    case 'dashboard':
      return <Dashboard />
    case 'calendar':
      return <Calendar />
    case 'replay':
      return <Replay />
    case 'history':
      return <History />
    case 'setup':
      return <SetupPage />
    case 'risk':
      return <RiskPage />
    case 'settings':
      return <SettingsView />
    case 'log':
      return <TradeLog filter={route.filter} />
    default:
      return <TradeLog />
  }
}

/** В приложении — статус автобэкапа в GitHub; в веб-версии — синк между устройствами. */
function SyncBadge({ compact }: { compact?: boolean }) {
  return isApp() ? <BackupBadge compact={compact} /> : <WebSyncBadge compact={compact} />
}

function BackupBadge({ compact }: { compact?: boolean }) {
  const s = useLiveQuery(() => db.meta.get(BACKUP_STATE))?.value as BackupState | undefined
  const at = s?.lastAt ? new Date(s.lastAt).toLocaleTimeString(LOCALE, { hour: '2-digit', minute: '2-digit' }) : null
  const [dot, text] = s?.error ? ['bg-loss', tr('Бэкап: ошибка')] : at ? ['bg-gain', tr('Бэкап в GitHub · {0}', at)] : ['bg-faint', tr('Бэкап ещё не было')]
  return (
    <a
      href="#/history"
      className={`flex items-center gap-1.5 text-xs text-faint hover:text-mute ${compact ? 'size-10 justify-center' : ''}`}
      title={s?.error ?? text}
      aria-label={compact ? text : undefined}
    >
      <span aria-hidden="true" className={`size-1.5 rounded-full ${dot}`} />
      {compact ? null : text}
    </a>
  )
}

function WebSyncBadge({ compact }: { compact?: boolean }) {
  const info = useSyncInfo()
  if (!info) return null
  const { cfg, state, pending } = info
  const [dot, text] = !cfg
    ? ['bg-faint', tr('Только на этом устройстве')]
    : state.lastError
      ? ['bg-loss', tr('Синк: ошибка')]
      : pending
        ? ['bg-warn', tr('Не отправлено: {0}', pending)]
        : ['bg-gain', tr('Синхронизировано')]
  return (
    <a
      href="#/settings"
      className={`flex items-center gap-1.5 text-xs text-faint hover:text-mute ${compact ? 'size-10 justify-center' : ''}`}
      data-testid="sync-status"
      title={state.lastError ?? text}
      aria-label={compact ? text : undefined}
    >
      <span aria-hidden="true" className={`size-1.5 rounded-full ${dot}`} />
      {compact ? null : text}
    </a>
  )
}

function Mark({ size = 28 }: { size?: number }) {
  return <img src="/logo.svg" alt="" width={size} height={size} className="rounded-[10px]" style={{ width: size, height: size }} />
}

function TopBar() {
  return (
    <header className="flex items-center justify-between gap-4 px-4 pt-[max(0.75rem,env(safe-area-inset-top))] pb-1 md:hidden">
      <a href="#/" className="flex items-center gap-2">
        <Mark size={24} />
        <span translate="no" className="text-[15px] font-semibold whitespace-nowrap">Trading Workspace</span>
      </a>
      <SyncBadge />
    </header>
  )
}

/** Развёрнута ли левая панель — читают пункты, чтобы показать подписи. */
const Wide = createContext(false)
const SIDEBAR_KEY = 'sidebar-wide'

/** Левая панель: рейл иконок 72 px или развёрнутая 220 px с подписями; выбор запоминается. */
function SideBar({ route }: { route: Route }) {
  const age = tradingAge(TRADING_SINCE, useNow(60_000))
  const [wide, setWide] = useState(() => localStorage.getItem(SIDEBAR_KEY) === '1')
  const toggle = () => {
    localStorage.setItem(SIDEBAR_KEY, wide ? '0' : '1')
    setWide(!wide)
  }
  const label = wide ? tr('Свернуть меню') : tr('Развернуть меню')
  return (
    <Wide.Provider value={wide}>
    <aside className={`sticky top-[var(--tb)] z-20 hidden h-[calc(100dvh-var(--tb))] shrink-0 flex-col items-center overflow-y-auto border-r border-line py-5 md:flex ${wide ? 'w-[220px] px-3' : 'w-[72px]'}`} aria-label="Trading Workspace">
      <a href="#/" title={age.text ? tr('Trading Workspace · в трейдинге {0}', age.text) : 'Trading Workspace'} aria-label={tr('Trading Workspace — журнал')} className={`mb-4 flex items-center gap-2.5 ${wide ? 'w-full px-1.5' : ''}`}>
        <Mark />
        {wide ? <span translate="no" className="text-[13px] font-semibold whitespace-nowrap">Trading Workspace</span> : null}
      </a>
      <AddButton desktop />
      <NavGroup title={tr('Рабочее пространство')} items={WORKSPACE_NAV} route={route} />
      <JournalSwitch route={route} />
      <NavGroup title={tr('Инструменты')} items={NAV.filter((n) => !JOURNAL_VIEWS.includes(n.name))} route={route} />
      <div className="mt-auto flex flex-col items-center gap-1">
        <Clock />
        <SyncBadge compact />
        <button type="button" onClick={toggle} aria-expanded={wide} aria-label={label} title={label} className="flex size-10 items-center justify-center rounded-[10px] text-faint transition-colors hover:text-fg">
          <svg viewBox="0 0 20 20" width="20" height="20" aria-hidden="true">
            <path d={wide ? 'M12 5l-5 5 5 5' : 'M8 5l5 5-5 5'} fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </button>
      </div>
    </aside>
    </Wide.Provider>
  )
}

function BottomBar({ route }: { route: Route }) {
  const left = NAV.slice(0, 2)
  const right = NAV.slice(2).filter((n) => n.name !== 'replay' && n.name !== 'history')
  const item = (n: (typeof NAV)[number]) => {
    const on = route.name === n.name
    return (
      <a
        key={n.name}
        href={n.href}
        aria-current={on ? 'page' : undefined}
        className={`flex min-h-12 flex-1 flex-col items-center justify-center gap-1 text-[11px] transition-colors ${on ? 'text-fg' : 'text-faint hover:text-mute'}`}
      >
        <NavIcon name={n.name} />
        <span className={on ? 'sel pb-0.5' : 'pb-0.5'}>{n.label}</span>
      </a>
    )
  }
  return (
    <nav aria-label={tr('Разделы')} className="fixed inset-x-0 bottom-0 z-20 border-t border-line bg-ink pb-[env(safe-area-inset-bottom)] md:hidden">
      <div className="mx-auto flex max-w-md items-center px-2 pt-1.5 pb-1.5">
        {left.map(item)}
        <AddButton />
        {right.map(item)}
      </div>
    </nav>
  )
}

function AddButton({ desktop }: { desktop?: boolean }) {
  const [open, setOpen] = useState(false)
  const wide = useContext(Wide) && desktop
  return (
    <div className={desktop ? `relative ${wide ? 'w-full' : ''}` : 'relative flex justify-center px-2'}>
      <button
        type="button"
        aria-expanded={open}
        aria-haspopup="menu"
        aria-label={tr('Добавить')}
        title={tr('Добавить')}
        onClick={() => setOpen((o) => !o)}
        className={`flex items-center justify-center rounded-[10px] bg-accent text-black transition-[transform,background-color] hover:bg-accent-hi active:scale-[0.97] ${wide ? 'h-10 w-full gap-2 text-sm font-medium' : desktop ? 'size-10' : 'size-12'}`}
      >
        <PlusIcon />
        {wide ? tr('Добавить') : null}
      </button>
      {open ? (
        <>
          <div className="fixed inset-0 z-30" onClick={() => setOpen(false)} />
          <div
            role="menu"
            className={`sheet-in z-40 w-56 overflow-hidden rounded-[10px] border border-line bg-raised shadow-[0_12px_28px_rgba(0,0,0,0.35)] ${
              /* fixed: the sidebar scrolls, so it would cut off an absolute menu */
              !desktop ? 'absolute bottom-16 left-1/2 -translate-x-1/2' : wide ? 'fixed mt-1.5' : 'fixed -mt-10 ml-12'
            }`}
          >
            <a role="menuitem" href="#/add" onClick={() => setOpen(false)} className="block px-4 py-3.5 hover:bg-white/5">
              <span className="block text-sm font-medium">{tr('Сделка')}</span>
              <span className="block text-xs text-faint">{tr('Вход, выход, скрины, разбор')}</span>
            </a>
            <a role="menuitem" href="#/import" onClick={() => setOpen(false)} className="block border-t border-line px-4 py-3.5 hover:bg-white/5">
              <span className="block text-sm font-medium">{tr('Импорт CSV')}</span>
              <span className="block text-xs text-faint">{tr('Сделки из Tradovate без ручного ввода')}</span>
            </a>
          </div>
        </>
      ) : null}
    </div>
  )
}

const rail = (wide: boolean) => `flex items-center rounded-[10px] transition-colors ${wide ? 'h-10 w-full gap-3 px-2.5 text-[13px]' : 'size-10 justify-center'}`
const Sep = () => <span aria-hidden="true" className={`my-3 h-px bg-line ${useContext(Wide) ? 'w-full' : 'w-5'}`} />

function NavGroup({ title, items, route }: { title: string; items: NavItem[]; route: Route }) {
  const wide = useContext(Wide)
  return (
    <>
      <Sep />
      <nav className={`flex flex-col items-center gap-1 ${wide ? 'w-full' : ''}`} aria-label={title}>
        {items.map((n) => {
          const on = route.name === n.name
          return (
            <a key={n.name} href={n.href} title={n.label} aria-label={n.label} aria-current={on ? 'page' : undefined} className={`${rail(wide)} ${on ? 'bg-on text-fg' : 'text-faint hover:text-fg'}`}>
              <NavIcon name={n.name} />
              {wide ? <span className="truncate">{n.label}</span> : null}
            </a>
          )
        })}
      </nav>
    </>
  )
}

/** Выбор журнала: Журнал, Итоги и Календарь показывают только его сделки. */
function JournalSwitch({ route }: { route: Route }) {
  const inJournal = JOURNAL_VIEWS.includes(route.name) || route.name === 'trade'
  const cur = useCurrentJournal()
  const list = journalsOf(settings)
  const wide = useContext(Wide)
  return (
    <>
      <Sep />
      <div role="radiogroup" aria-label={tr('Журналы')} className={`flex flex-col items-center gap-1 ${wide ? 'w-full' : ''}`}>
        {list.map((j) => {
          const on = j.id === cur
          return (
            <button
              key={j.id}
              type="button"
              role="radio"
              aria-checked={on}
              aria-label={j.name}
              title={j.name}
              onClick={() => {
                setCurrentJournal(j.id)
                // Клик по журналу открывает его ленту; внутри журнала — остаётся на той же вкладке (Сделки / Итоги / Календарь).
                if (!JOURNAL_VIEWS.includes(parseHash(window.location.hash).name)) window.location.hash = '#/'
              }}
              aria-current={on && inJournal ? 'page' : undefined}
              className={`${rail(wide)} text-[13px] font-medium ${on && inJournal ? 'bg-on text-fg' : on ? 'text-fg' : 'text-faint hover:text-fg'}`}
            >
              <span className={wide ? 'w-5 shrink-0 text-center' : ''}>{j.name.slice(0, 1).toUpperCase()}</span>
              {wide ? <span className="truncate">{j.name}</span> : null}
            </button>
          )
        })}
      </div>
    </>
  )
}

/** Секундный тик для часов и стажа. */
function useNow(ms: number) {
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), ms)
    return () => clearInterval(t)
  }, [ms])
  return now
}

const pad = (n: number) => String(n).padStart(2, '0')

/** Местное время ЧЧ:ММ; пояс и время Нью-Йорка — в подсказке. */
function Clock() {
  const now = useNow(1000)
  const off = -now.getTimezoneOffset() / 60
  const utc = `UTC${off >= 0 ? '+' : '−'}${Math.abs(off)}`
  const ny = now.toLocaleTimeString(LOCALE, { timeZone: 'America/New_York', hour: '2-digit', minute: '2-digit' })
  return (
    <p className="num text-center text-[12px] text-mute" title={`${utc} · NY ${ny}`}>
      {pad(now.getHours())}:{pad(now.getMinutes())}
    </p>
  )
}
