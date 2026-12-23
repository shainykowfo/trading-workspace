// Стартовые значения. В приложении их дополняет «Документы/Trading Journal Data/profile.json»,
// в веб-версии — src/local/profile.ts. Ни того, ни другого может не быть.
import { tr } from './i18n'
import type { Settings } from '../types'
import type { Question } from './reflection'
import type { WorkspacePages } from './workspace'
import { userProfile, type UserProfile } from './userProfile'

export interface Profile {
  /** Дата первой сделки (ISO) — счётчик стажа; null — не показывать. */
  tradingSince: string | null
  /** owner/name приватного репо с данными — подсказка в форме синка. */
  dataRepo: string
  checklist: string[]
  tags: Settings['tags']
  questions: { exec: Question[]; loss: Question[]; miss: Question[] }
  workspace: WorkspacePages
  /** Задание для AI-коуча: repo — репо данных, list — список сделок. */
  coachTask: (repo: string, list: string) => string
}

const DEFAULTS: Profile = {
  tradingSince: null,
  dataRepo: '',
  checklist: [tr('Контекст старшего таймфрейма ясен'), tr('Сетап из плана'), tr('Есть подтверждение входа'), tr('Нет важных новостей рядом'), tr('Стоп и цель стоят'), tr('Риск по плану')],
  tags: {
    setup: ['Breakout', 'Pullback', 'Reversal', 'Range', 'Trend'],
    mistakes: [tr('Ранний вход'), tr('Поздний вход'), tr('Сдвинул SL'), tr('Ранний выход'), tr('Вне модели')],
    violations: [tr('Вне окна'), tr('Лимит сделок'), tr('Риск выше плана'), tr('Без SL'), tr('SKIP-условие')],
    emotions: [tr('Спокойно'), 'FOMO', tr('Страх'), tr('Жадность'), tr('Злость'), tr('Скука')],
    keyLevel: ['M15', 'M30', 'H1', 'H4', 'D1'],
    trigger: ['Break', 'Retest', 'Rejection'],
    target: ['Previous high/low', 'Session high/low', 'Key level', 'Fixed R'],
    skipReasons: ['Bank holiday', tr('Важные новости'), tr('Контекст неясен'), tr('Лимит сделок')],
  },
  questions: {
    exec: [
      { id: 'exec-1', text: tr('Идея сделки была до входа или подогнана под позицию?') },
      { id: 'exec-2', text: tr('Какой уровень был главным и почему?') },
      { id: 'exec-3', text: tr('Подтверждение входа было чистым или натянутым?') },
      { id: 'exec-4', text: tr('Вход, стоп и тейк — строго по плану? Что отличалось?') },
      { id: 'exec-5', text: tr('Было ли SKIP-условие, которое я пропустил?') },
      { id: 'exec-6', text: tr('Одно изменение, если завтра будет такая же сделка.') },
    ],
    loss: [
      { id: 'loss-1', text: tr('Все шаги модели были до входа — или один «почти»?') },
      { id: 'loss-2', text: tr('Убыток по системе или нарушение? Какое правило?') },
      { id: 'loss-3', text: tr('Вошёл по подтверждению или догонял?') },
      { id: 'loss-4', text: tr('Стоп за структурой, риск по плану?') },
      { id: 'loss-5', text: tr('Принял стоп сразу? Повлияло ли это на следующую сделку?') },
      { id: 'loss-6', text: tr('Повторяется ли это в последних 20 сделках?') },
    ],
    miss: [
      { id: 'miss-1', text: tr('Сетап был виден в моменте или только постфактум?') },
      { id: 'miss-2', text: tr('Что помешало: не у экрана, сомнение, ждал цену лучше, SKIP-правило, лимит сделок?') },
      { id: 'miss-3', text: tr('Если пропуск по правилу — это правильный пропуск. Это он?') },
      { id: 'miss-4', text: tr('Где были триггер, стоп и цель по плану?') },
      { id: 'miss-5', text: tr('Сколько R дал бы плановый выход (не экстремум движения)?') },
      { id: 'miss-6', text: tr('Что изменить в подготовке, чтобы взять такой же завтра?') },
    ],
  },
  workspace: {
    schema: 1,
    updatedAt: '2026-01-01T00:00:00.000Z',
    setup: {
      session: '9:30–11:00 AM ET',
      steps: [tr('Контекст → уровень старшего таймфрейма'), tr('Сетап → паттерн из плана'), tr('Вход → подтверждение на младшем таймфрейме')],
      skip: [tr('Важные новости рядом'), tr('Контекст неясен'), tr('Лимит сделок исчерпан')],
      examples: [],
    },
    risk: {
      rules: [
        { label: tr('Риск на сделку'), value: '1 %', note: tr('От счёта. Размер позиции считается от стопа, а не наоборот.') },
        { label: 'RR', value: tr('мин. 1'), note: tr('До ближайшей цели. Меньше — сделку пропустить.') },
        { label: tr('Макс. сделок в день'), value: '2' },
      ],
    },
  },
  coachTask: (repo, list) => tr('Разбери сделки из очереди «На разбор» Trading Workspace.\n\nРепо данных: {0}. Сделки — trades/YYYY/MM/<id>.json, скриншоты — shots/YYYY/MM/<id>_*.webp, день — days/YYYY-MM-DD.md, правила — workspace.json.\n\nСделки:\n{1}\n\nДля каждой сделки создай reviews/<id>.md:\n---\ntradeUpdatedAt: <updatedAt сделки из списка>\n---\n## Разбор\nчто было по плану, где отступление от правил, оценка исполнения\n## Давление\n2–3 места, где было давление, и что сделать в следующий раз\n## Паттерн за 20 сделок\nчто повторяется в последних 20 сделках из trades/\n\nПиши коротко, без мотивации. Все файлы — одним коммитом в main, потом git push.', repo || '<owner/name>', list),
}

const local = Object.values(import.meta.glob<{ profile: Partial<Profile> }>('../local/profile.ts', { eager: true }))[0]?.profile

/** В JSON задание коучу — строка: {0} — репо, {1} — список сделок. */
export function fromFile(file: UserProfile | undefined): Partial<Profile> {
  if (!file) return {}
  const { lang: _lang, coachTask, ...rest } = file
  const known = Object.fromEntries(Object.entries(rest).filter(([k, v]) => k in DEFAULTS && v != null)) as Partial<Profile>
  if (typeof coachTask !== 'string') return known
  return { ...known, coachTask: (repo, list) => coachTask.replace(/\{([01])\}/g, (_, i) => (i === '0' ? repo : list)) }
}

export const profile: Profile = { ...DEFAULTS, ...local, ...fromFile(userProfile) }
