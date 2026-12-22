// Синк с приватным репо с данными через GitHub Git Data API (план v3, §2).
// ref → tree (recursive) → сравнение SHA с манифестом прошлого синка → качаем только изменённое →
// пачка изменений = один commit → PATCH ref force:false; 422 (кто-то успел раньше) → заново, ≤ 3 раз.
// Конфликт: last-write-wins по (updatedAt, rev, deviceId); проигравшая версия сохраняется локально.
import { tr } from './i18n'
import type { DayNote, Missed, SyncedSettings, Trade } from '../types'
import { db, getDeviceId } from './db'
import { kindOf, localTextFiles, parseRecord, parseReview } from './files'
import { normalizeSettings, SETTINGS_TOUCH, saveSettingsFromSync } from './settings'

export interface SyncConfig {
  token: string
  /** owner/name */
  repo: string
  branch: string
  /** Дата истечения токена (YYYY-MM-DD) — напоминание за 14 дней. */
  expiresAt?: string
}

export interface Conflict {
  path: string
  at: string
  /** Версия, которая проиграла LWW. */
  lost: unknown
}

export interface SyncState {
  lastCommit: string | null
  lastTree: string | null
  manifest: Record<string, string>
  lastAt: string | null
  lastError: string | null
  conflicts: Conflict[]
}

const CFG = 'sync.config'
const STATE = 'sync.state'
const EMPTY: SyncState = { lastCommit: null, lastTree: null, manifest: {}, lastAt: null, lastError: null, conflicts: [] }
/** Скриншоты старше этого скачиваются только при открытии сделки. */
const SHOT_DAYS = 60

export async function getConfig(): Promise<SyncConfig | null> {
  const v = (await db.meta.get(CFG))?.value as SyncConfig | undefined
  return v?.token && v.repo ? v : null
}

export async function setConfig(cfg: SyncConfig | null): Promise<void> {
  if (cfg) await db.meta.put({ key: CFG, value: cfg })
  else await db.meta.delete(CFG)
  // Новый репо или токен → манифест прошлого репо недействителен.
  await db.meta.put({ key: STATE, value: EMPTY })
}

export async function getState(): Promise<SyncState> {
  return { ...EMPTY, ...((await db.meta.get(STATE))?.value as Partial<SyncState> | undefined) }
}

async function putState(patch: Partial<SyncState>) {
  await db.meta.put({ key: STATE, value: { ...(await getState()), ...patch } })
}

// ---------- GitHub ----------

export class GitHubError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

function api(cfg: SyncConfig) {
  return async <T>(path: string, init?: { method?: string; body?: unknown }): Promise<T> => {
    const res = await fetch(`https://api.github.com/repos/${cfg.repo}${path}`, {
      method: init?.method ?? 'GET',
      cache: 'no-store',
      headers: {
        Authorization: `Bearer ${cfg.token}`,
        Accept: 'application/vnd.github+json',
        'X-GitHub-Api-Version': '2022-11-28',
        ...(init?.body ? { 'Content-Type': 'application/json' } : {}),
      },
      body: init?.body ? JSON.stringify(init.body) : undefined,
    })
    if (!res.ok) {
      const text = await res.text().catch(() => '')
      throw new GitHubError(res.status, humanError(res.status, text))
    }
    return (await res.json()) as T
  }
}

function humanError(status: number, text: string): string {
  if (status === 401) return tr('Токен не подходит или истёк — создайте новый.')
  if (status === 403) return /rate limit/i.test(text) ? tr('Лимит запросов GitHub — синк повторится позже.') : tr('У токена нет доступа к репо (нужно Contents: Read and write).')
  if (status === 404) return tr('Репо или ветка не найдены — проверьте имя репо.')
  return `GitHub ${status}: ${text.slice(0, 160)}`
}

// ---------- SHA и base64 ----------

const enc = new TextEncoder()
const dec = new TextDecoder()

export async function gitSha(data: string | Uint8Array): Promise<string> {
  const bytes = typeof data === 'string' ? enc.encode(data) : data
  const head = enc.encode(`blob ${bytes.byteLength}\0`)
  const all = new Uint8Array(head.byteLength + bytes.byteLength)
  all.set(head)
  all.set(bytes, head.byteLength)
  const hash = await crypto.subtle.digest('SHA-1', all)
  return Array.from(new Uint8Array(hash), (b) => b.toString(16).padStart(2, '0')).join('')
}

function toBase64(bytes: Uint8Array): string {
  let s = ''
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(s)
}

function fromBase64(b64: string): Uint8Array {
  const s = atob(b64.replace(/\s/g, ''))
  const out = new Uint8Array(s.length)
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i)
  return out
}

// ---------- LWW ----------

export type Versioned = { updatedAt: string; rev?: number; deviceId: string }

/** true — a новее b. */
export function newer(a: Versioned, b: Versioned): boolean {
  if (a.updatedAt !== b.updatedAt) return a.updatedAt > b.updatedAt
  if ((a.rev ?? 0) !== (b.rev ?? 0)) return (a.rev ?? 0) > (b.rev ?? 0)
  return a.deviceId > b.deviceId
}

// ---------- синк ----------

export interface SyncResult {
  pulled: number
  pushed: number
  conflicts: number
  /** Пришли настройки с другого устройства — экран надо перечитать. */
  settingsChanged: boolean
}

let running: Promise<SyncResult | null> | null = null

/** Один синк за раз; повторный вызов во время синка ждёт текущий. */
export function syncNow(): Promise<SyncResult | null> {
  running ??= run().finally(() => (running = null))
  return running
}

async function run(): Promise<SyncResult | null> {
  const cfg = await getConfig()
  if (!cfg) return null
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return null
  try {
    for (let attempt = 0; attempt < 3; attempt++) {
      const r = await once(cfg)
      if (r) {
        await putState({ lastAt: new Date().toISOString(), lastError: null })
        return r
      }
    }
    throw new Error(tr('Не удалось записать: репо меняли одновременно трижды подряд.'))
  } catch (e) {
    await putState({ lastError: e instanceof Error ? e.message : String(e) })
    throw e
  }
}

interface TreeEntry {
  path: string
  type: string
  sha: string
}

/** Один проход. null — ref ушёл вперёд во время записи (422), надо повторить. */
async function once(cfg: SyncConfig): Promise<SyncResult | null> {
  const gh = api(cfg)
  const state = await getState()
  const ref = await gh<{ object: { sha: string } }>(`/git/ref/heads/${encodeURIComponent(cfg.branch)}`)
  const head = ref.object.sha

  let treeSha: string
  let remote: Map<string, string>
  if (head === state.lastCommit && state.lastTree) {
    treeSha = state.lastTree
    remote = new Map(Object.entries(state.manifest))
  } else {
    const commit = await gh<{ tree: { sha: string } }>(`/git/commits/${head}`)
    treeSha = commit.tree.sha
    const tree = await gh<{ tree: TreeEntry[]; truncated: boolean }>(`/git/trees/${treeSha}?recursive=1`)
    if (tree.truncated) throw new Error(tr('Дерево репо слишком большое для одного запроса.'))
    remote = new Map(tree.tree.filter((e) => e.type === 'blob').map((e) => [e.path, e.sha]))
  }

  const result: SyncResult = { pulled: 0, pushed: 0, conflicts: 0, settingsChanged: false }
  const manifest = state.manifest
  const conflicts: Conflict[] = []
  const deviceId = await getDeviceId()

  // ---- pull: только файлы, чей SHA изменился с прошлого синка ----
  const blobText = async (sha: string) => dec.decode(fromBase64((await gh<{ content: string }>(`/git/blobs/${sha}`)).content))
  const localBefore = await localTextFiles()

  for (const [path, sha] of remote) {
    if (manifest[path] === sha) continue
    const kind = kindOf(path)
    if (kind === 'review') {
      await db.reviews.put(parseReview(path, await blobText(sha), sha))
      result.pulled++
      continue
    }
    if (kind === 'shot') {
      if (!(await db.shots.get(path)) && isRecentShot(path)) {
        await downloadShot(gh, path, sha)
        result.pulled++
      }
      continue
    }
    // workspace.json — только локальный бэкап (синк между устройствами его не ведёт).
    if (kind === 'other' || kind === 'workspace') continue
    const rec = parseRecord(path, await blobText(sha)) as Trade | Missed | DayNote | SyncedSettings | null
    if (!rec) continue
    const mine = localBefore.get(path)
    const localDirty = mine ? (await gitSha(mine.text)) !== manifest[path] : false
    const changed = await mergeIn(path, rec, mine?.rec as Versioned | undefined, localDirty, conflicts)
    if (changed === 'settings') result.settingsChanged = true
    if (changed) result.pulled++
  }
  // Убрано на другом устройстве (было в репо при прошлом синке, теперь нет): убрать и здесь,
  // иначе push вернёт файл обратно. Запись, которую здесь правили после синка, остаётся.
  for (const [path, sha] of Object.entries(manifest)) {
    if (remote.has(path)) continue
    const kind = kindOf(path)
    if (kind === 'review') await db.reviews.delete(path.slice(8, -3))
    else if (kind === 'shot') await db.shots.delete(path)
    else if (kind === 'trade' || kind === 'missed' || kind === 'day') {
      const mine = localBefore.get(path)
      if (!mine || (await gitSha(mine.text)) !== sha) continue
      const id = (mine.rec as { id: string }).id
      await (kind === 'trade' ? db.trades : kind === 'missed' ? db.missed : db.days).delete(id)
    }
  }

  // ---- push: всё, что локально отличается от репо ----
  const uploads: { path: string; sha: string; content: string }[] = []
  for (const [path, { text }] of await localTextFiles()) {
    const sha = await gitSha(text)
    if (remote.get(path) !== sha) uploads.push({ path, sha, content: toBase64(enc.encode(text)) })
  }
  for (const shot of await db.shots.toArray()) {
    if (remote.has(shot.path)) continue
    const bytes = new Uint8Array(await shot.blob.arrayBuffer())
    uploads.push({ path: shot.path, sha: await gitSha(bytes), content: toBase64(bytes) })
  }

  const nextManifest = Object.fromEntries(remote)
  if (uploads.length) {
    for (let i = 0; i < uploads.length; i += 4)
      await Promise.all(
        uploads.slice(i, i + 4).map(async (u) => {
          const b = await gh<{ sha: string }>('/git/blobs', { method: 'POST', body: { content: u.content, encoding: 'base64' } })
          u.sha = b.sha
        }),
      )
    const tree = await gh<{ sha: string }>('/git/trees', {
      method: 'POST',
      body: { base_tree: treeSha, tree: uploads.map((u) => ({ path: u.path, mode: '100644', type: 'blob', sha: u.sha })) },
    })
    const commit = await gh<{ sha: string }>('/git/commits', {
      method: 'POST',
      body: { message: tr('sync {0}: {1} файл(ов)', deviceId, uploads.length), tree: tree.sha, parents: [head] },
    })
    try {
      await gh(`/git/refs/heads/${encodeURIComponent(cfg.branch)}`, { method: 'PATCH', body: { sha: commit.sha, force: false } })
    } catch (e) {
      // 422: ветка ушла вперёд — перечитываем и сливаем заново. Локальные данные не тронуты.
      if (e instanceof GitHubError && e.status === 422) {
        await saveConflicts(conflicts)
        await putState({ manifest: nextManifest, lastCommit: head, lastTree: treeSha })
        return null
      }
      throw e
    }
    for (const u of uploads) nextManifest[u.path] = u.sha
    await putState({ lastCommit: commit.sha, lastTree: tree.sha, manifest: nextManifest })
    result.pushed = uploads.length
  } else {
    await putState({ lastCommit: head, lastTree: treeSha, manifest: nextManifest })
  }
  result.conflicts = conflicts.length
  await saveConflicts(conflicts)
  return result
}

export async function saveConflicts(list: Conflict[]) {
  if (!list.length) return
  const s = await getState()
  await putState({ conflicts: [...s.conflicts, ...list].slice(-50) })
}

/** Записать пришедшую версию, если она выигрывает LWW. Возвращает, что поменялось. */
export async function mergeIn(
  path: string,
  rec: Trade | Missed | DayNote | SyncedSettings,
  mine: Versioned | undefined,
  localDirty: boolean,
  conflicts: Conflict[],
): Promise<false | 'record' | 'settings'> {
  const at = new Date().toISOString()
  if (mine && !newer(rec as Versioned, mine)) {
    // Локальная версия новее — она уйдёт в репо; чужая остаётся в истории git.
    if (localDirty && JSON.stringify(rec) !== JSON.stringify(mine)) conflicts.push({ path, at, lost: rec })
    return false
  }
  if (mine && localDirty) conflicts.push({ path, at, lost: mine })

  if ('accounts' in rec) {
    await db.meta.put({ key: 'accounts', value: rec.accounts })
    await saveSettingsFromSync(normalizeSettings(rec.settings))
    await db.meta.put({ key: SETTINGS_TOUCH, value: rec.updatedAt })
    return 'settings'
  }
  if (rec.kind === 'trade') await db.trades.put(rec)
  else if (rec.kind === 'missed') await db.missed.put(rec)
  else await db.days.put(rec)
  return 'record'
}

function isRecentShot(path: string): boolean {
  const m = /^shots\/(\d{4})\/(\d{2})\//.exec(path)
  if (!m) return false
  const monthStart = Date.UTC(Number(m[1]), Number(m[2]) - 1, 1)
  return Date.now() - monthStart < (SHOT_DAYS + 31) * 86_400_000
}

async function downloadShot(gh: ReturnType<typeof api>, path: string, sha: string) {
  const b = await gh<{ content: string }>(`/git/blobs/${sha}`)
  const bytes = fromBase64(b.content)
  const recordId = path.split('/').pop()!.split('_')[0]
  const type = path.endsWith('.jpg') ? 'image/jpeg' : 'image/webp'
  await db.shots.put({ path, recordId, blob: new Blob([bytes as BlobPart], { type }) })
}

/** Старый скриншот, которого нет на устройстве: скачать при открытии сделки. */
export async function ensureShot(path: string): Promise<void> {
  if (await db.shots.get(path)) return
  const cfg = await getConfig()
  const sha = (await getState()).manifest[path]
  if (!cfg || !sha) return
  await downloadShot(api(cfg), path, sha)
}

/** Сколько записей изменено после последнего удачного синка (для «N не отправлено»). */
export async function pendingCount(): Promise<number> {
  const { lastAt } = await getState()
  if (!lastAt) return (await db.trades.count()) + (await db.missed.count()) + (await db.days.count())
  const after = (t: { updatedAt: string }) => t.updatedAt > lastAt
  return (await db.trades.filter(after).count()) + (await db.missed.filter(after).count()) + (await db.days.filter(after).count())
}

/** Проверка токена и репо перед сохранением. */
export async function checkConfig(cfg: SyncConfig): Promise<void> {
  await api(cfg)(`/git/ref/heads/${encodeURIComponent(cfg.branch)}`)
}

// ---------- расписание (план §2, iOS) ----------

let timer: ReturnType<typeof setTimeout> | undefined
let started = false

/** Синк через 2 с после правки. */
export function scheduleSync(delay = 2000) {
  clearTimeout(timer)
  timer = setTimeout(() => void syncNow().catch(() => {}), delay)
}

export function startAutoSync(onSettings: () => void) {
  if (started) return
  started = true
  const go = () =>
    void syncNow()
      .then((r) => r?.settingsChanged && onSettings())
      .catch(() => {})
  go()
  document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && go())
  window.addEventListener('online', go)
  setInterval(() => document.visibilityState === 'visible' && go(), 5 * 60_000)
  for (const table of [db.trades, db.missed, db.days] as const) {
    table.hook('creating', () => scheduleSync())
    table.hook('updating', () => {
      scheduleSync()
    })
  }
  db.meta.hook('creating', (key) => {
    if (key === SETTINGS_TOUCH) scheduleSync()
  })
  db.meta.hook('updating', (_m, key) => {
    if (key === SETTINGS_TOUCH) scheduleSync()
  })
  db.shots.hook('creating', () => scheduleSync())
}
