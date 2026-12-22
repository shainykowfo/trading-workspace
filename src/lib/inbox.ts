// Входящие: Documents/Trading Journal Data/inbox/*.json (+ скрины рядом).
// Новая сделка — поля date/time/side и r или outcome; правка — id сделки и только меняемые поля.
import { tr } from './i18n'
import type { Outcome, Side, Trade } from '../types'
import { isApp } from './backup'
import { db, getDeviceId } from './db'
import { compressImage } from './images'
import { newShotId, saveTrade, type DraftShot, type TradeInput } from './repo'
import { settings } from './settings'
import { isOutsideWindow, nowIso, nyToUtc } from './time'

async function invoke<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  const { invoke } = await import('@tauri-apps/api/core')
  return invoke<T>(cmd, args)
}

interface Item {
  id?: string
  journal?: string
  symbol?: string
  date?: string
  time?: string
  side?: Side
  outcome?: Outcome
  r?: number | null
  rr?: number | null
  followedRules?: boolean
  setup?: string[]
  mistakes?: string[]
  violations?: string[]
  keyLevel?: string[]
  trigger?: string[]
  target?: string[]
  flags?: string[]
  addFlags?: string[]
  removeFlags?: string[]
  notes?: string
  toReview?: boolean
  archived?: boolean
  /** Имена картинок в папке inbox. */
  shots?: string[]
}

const strs = (v: unknown): string[] | undefined => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : undefined)
const num = (v: unknown): number | null | undefined => (v === null ? null : typeof v === 'number' && Number.isFinite(v) ? v : undefined)

async function shotDrafts(names: string[] | undefined, used: Set<string>): Promise<DraftShot[]> {
  const out: DraftShot[] = []
  for (const n of names ?? []) {
    const bytes = await invoke<ArrayBuffer>('inbox_read', { name: n })
    const fresh = await compressImage(new Blob([bytes]))
    out.push({ id: newShotId(), kind: 'execution', fresh })
    used.add(n)
  }
  return out
}

function outcomeOf(it: Item): Outcome | null {
  if (it.outcome === 'win' || it.outcome === 'loss' || it.outcome === 'be') return it.outcome
  if (typeof it.r === 'number') return it.r > 0 ? 'win' : it.r < 0 ? 'loss' : 'be'
  return null
}

async function createTrade(it: Item, used: Set<string>): Promise<string> {
  if (!it.date || !/^\d{4}-\d{2}-\d{2}$/.test(it.date)) throw new Error('date YYYY-MM-DD')
  if (!it.time || !/^\d{2}:\d{2}$/.test(it.time)) throw new Error('time HH:MM (NY)')
  if (it.side !== 'long' && it.side !== 'short') throw new Error('side long|short')
  const outcome = outcomeOf(it)
  if (!outcome) throw new Error(tr('r или outcome'))
  const rr = num(it.rr) ?? null
  const r = typeof it.r === 'number' ? it.r : outcome === 'loss' ? -1 : outcome === 'be' ? 0 : rr
  if (r === null) throw new Error(tr('r (или rr при тейке)'))
  const entryAt = nyToUtc(it.date, it.time)
  const input: TradeInput = {
    symbol: it.symbol || 'NQ',
    side: it.side,
    entryAt,
    exitAt: entryAt,
    outcome,
    pnlCents: 0,
    riskCents: null,
    r,
    rManual: true,
    grade: null,
    emotion: null,
    acceptedLoss: null,
    followedRules: it.followedRules ?? true,
    violations: strs(it.violations) ?? [],
    outsideWindow: isOutsideWindow(entryAt, settings.window),
    setup: strs(it.setup) ?? [],
    mistakes: strs(it.mistakes) ?? [],
    notes: typeof it.notes === 'string' ? it.notes : '',
    reflection: {},
    toReview: it.toReview ?? false,
    archived: false,
    accountId: null,
    journalId: it.journal || 'live',
    keyLevel: strs(it.keyLevel) ?? [],
    trigger: strs(it.trigger) ?? [],
    target: strs(it.target) ?? [],
    rr,
    flags: strs(it.flags) ?? [],
  }
  return saveTrade(input, await shotDrafts(it.shots, used))
}

/** Правка: меняются только переданные поля; скрины добавляются к старым. */
async function patchTrade(it: Item, prev: Trade, used: Set<string>): Promise<void> {
  const p: Partial<Trade> = {}
  for (const k of ['setup', 'mistakes', 'violations', 'keyLevel', 'trigger', 'target', 'flags'] as const) {
    const v = strs(it[k])
    if (v) p[k] = v
  }
  const flags = new Set(p.flags ?? prev.flags ?? [])
  for (const f of strs(it.addFlags) ?? []) flags.add(f)
  for (const f of strs(it.removeFlags) ?? []) flags.delete(f)
  if (it.addFlags || it.removeFlags || p.flags) p.flags = [...flags]
  if (typeof it.notes === 'string') p.notes = it.notes
  if (typeof it.followedRules === 'boolean') p.followedRules = it.followedRules
  if (typeof it.toReview === 'boolean') p.toReview = it.toReview
  if (typeof it.archived === 'boolean') p.archived = it.archived
  if (it.journal) p.journalId = it.journal
  if (num(it.rr) !== undefined) p.rr = num(it.rr)
  if (typeof it.r === 'number') {
    p.r = it.r
    p.rManual = true
    p.outcome = outcomeOf(it) ?? prev.outcome
  }
  const drafts = await shotDrafts(it.shots, used)
  if (drafts.length) {
    // Через saveTrade: он пишет блобы скринов и ведёт rev.
    const { id, schema, createdAt, updatedAt, rev, deviceId, deletedAt, kind, shots, ...rest } = prev
    void schema; void createdAt; void updatedAt; void rev; void deviceId; void deletedAt; void kind
    const keep: DraftShot[] = shots.map((s) => ({ id: s.id, kind: s.kind, path: s.path, w: s.w, h: s.h }))
    await saveTrade({ ...rest, ...p } as TradeInput, [...keep, ...drafts], id)
    return
  }
  const deviceId = await getDeviceId()
  await db.trades.put({ ...prev, ...p, rev: prev.rev + 1, updatedAt: nowIso(), deviceId })
}

let running = false

/** Забрать все JSON из inbox. Возвращает число применённых записей. */
export async function importInbox(): Promise<number> {
  if (!isApp() || running) return 0
  running = true
  let applied = 0
  try {
    const names = await invoke<string[]>('inbox_list')
    for (const name of names.filter((n) => n.toLowerCase().endsWith('.json'))) {
      const used = new Set<string>()
      try {
        const bytes = await invoke<ArrayBuffer>('inbox_read', { name })
        const raw = JSON.parse(new TextDecoder().decode(bytes)) as Item | Item[]
        for (const it of Array.isArray(raw) ? raw : [raw]) {
          const prev = it.id ? await db.trades.get(it.id) : undefined
          if (it.id && !prev) throw new Error(tr('нет сделки {0}', it.id))
          if (prev) await patchTrade(it, prev, used)
          else await createTrade(it, used)
          applied++
        }
        await invoke('inbox_done', { names: [name, ...used], failed: false })
      } catch (e) {
        console.error('inbox', name, e)
        await invoke('inbox_done', { names: [name], failed: true }).catch(() => undefined)
      }
    }
  } finally {
    running = false
  }
  return applied
}
