// Формат данных NYM Journal. Источник правды для schema/schema.json — менять вместе.
// Деньги — целые центы. Время — ISO 8601 в UTC; показ и границы дня — America/New_York.

export type Side = 'long' | 'short'
export type Outcome = 'win' | 'loss' | 'be'
export type Grade = 'A' | 'B' | 'C'
export type ShotKind = 'execution' | 'context' | 'news' | 'other'

export interface Shot {
  id: string
  kind: ShotKind
  /** Путь в data-репо: shots/YYYY/MM/<tradeId>_<shotId>.webp (.jpg, если браузер не кодирует WebP) */
  path: string
  w?: number
  h?: number
}

/** Общие поля записи, которая синкается. */
export interface RecordBase {
  /** 20261202-094210-a1b2c3 — не меняется никогда, из него строится путь файла. */
  id: string
  schema: 1
  createdAt: string
  updatedAt: string
  /** Растёт на 1 при каждой правке — второй ключ LWW. */
  rev: number
  /** Устройство последней правки — третий ключ LWW. */
  deviceId: string
  /** Tombstone: запись удалена, файл в репо остаётся. */
  deletedAt: string | null
}

export interface Trade extends RecordBase {
  kind: 'trade'
  symbol: string
  side: Side
  entryAt: string
  exitAt: string
  outcome: Outcome
  pnlCents: number
  /** null — риск не указан; тогда R пустой (пустой R ≠ 0). */
  riskCents: number | null
  r: number | null
  /** true — R поправлен руками и не пересчитывается. */
  rManual: boolean
  grade: Grade | null
  emotion: string | null
  acceptedLoss: boolean | null
  followedRules: boolean
  violations: string[]
  /** Ставится сам: вход вне окна 9:30–11:00 NY. */
  outsideWindow: boolean
  setup: string[]
  mistakes: string[]
  notes: string
  /** id вопроса рефлексии → ответ. */
  reflection: Record<string, string>
  shots: Shot[]
  /** Нужен разбор коуча (вкладка To review). */
  toReview: boolean
  /** Архивные скрыты из лога, но в метрики входят. */
  archived: boolean
  /** Аккаунт prop-фирмы; null/нет — не указан. Дневной лимит убытка берётся из аккаунта. */
  accountId?: string | null
  /** Отмеченные пункты чек-листа перед входом; нет поля — сделка до чек-листа. */
  checklist?: string[]
  /** Журнал (Live, Бэктест…); нет поля — основной live-журнал. */
  journalId?: string | null
  /** Причины входа, как в Notion «Backtest my System»: уровень входа, триггер, цель. */
  keyLevel?: string[]
  trigger?: string[]
  target?: string[]
  /** Плановый RR до цели; при тейке R = RR. */
  rr?: number | null
  /** Отметки внешнего скрипта для фильтра (bank holiday, red news, вне окна…). В метрики входят, фильтруются в Итогах. */
  flags?: string[]
}

/** Аккаунт (prop-фирма или демо). Лимиты — по правилам фирмы, в центах. */
export interface Account {
  id: string
  name: string
  /** Дневной лимит убытка фирмы; null — у аккаунта его нет. */
  dailyLossCents: number | null
  /** Max loss / drawdown аккаунта — для справки. */
  maxLossCents: number | null
  /** Закрытые и слитые аккаунты — скрыты из выбора, сделки остаются. */
  closed: boolean
}

/** Пропущенный сетап. В P&L и метрики не входит никогда. */
export interface Missed extends RecordBase {
  kind: 'missed'
  symbol: string
  side: Side | null
  at: string
  /** Причина пропуска одним словом. */
  reason: string
  potentialR: number | null
  notes: string
  shots: Shot[]
  /** Журнал; нет поля — основной live-журнал. */
  journalId?: string | null
}

export type JournalRecord = Trade | Missed

export interface Settings {
  schema: 1
  timezone: 'America/New_York'
  /** Окно торговли по NY, HH:MM. */
  window: { start: string; end: string }
  defaultRiskCents: number
  maxTradesPerDay: number
  /** null — не задан, решается на этапе 2. */
  dailyLossLimitCents: number | null
  /** Чек-лист правил перед входом — пункты по порядку. */
  checklist?: string[]
  /** Торговые журналы со своей статистикой; нет — Live и Бэктест. */
  journals?: { id: string; name: string }[]
  tags: {
    setup: string[]
    mistakes: string[]
    violations: string[]
    emotions: string[]
    skipReasons: string[]
    keyLevel?: string[]
    trigger?: string[]
    target?: string[]
  }
}

/** Дневная карточка: до 9:30 — план, после 11:00 — итог. Файл days/YYYY-MM-DD.md, id = дата. */
export interface DayNote extends RecordBase {
  kind: 'day'
  /** YYYY-MM-DD по NY; совпадает с id. */
  date: string
  dol: string
  news: string
  plan: string
  /** Две строки итога после 11:00. */
  summary: string
  lesson: string
}

/** Разбор коуча из reviews/<tradeId>.md — пишет Claude Code, приложение только читает. */
export interface Review {
  tradeId: string
  /** updatedAt сделки на момент разбора: если сделку правили позже — «разбор устарел». */
  tradeUpdatedAt: string | null
  markdown: string
  sha: string
}

/** settings.json в data-репо: аккаунты и правка настроек, LWW целиком. */
export interface SyncedSettings {
  schema: 1
  updatedAt: string
  deviceId: string
  accounts: Account[]
  settings: Settings
}
