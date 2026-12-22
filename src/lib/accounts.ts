// Аккаунты живут в meta (уйдут в settings.json на этапе 3, синк).
import { useLiveQuery } from 'dexie-react-hooks'
import type { Account } from '../types'
import { db } from './db'
import { randomHex } from './ids'
import { touchSettings } from './settings'

const KEY = 'accounts'
const LAST = 'lastAccountId'

export function useAccounts(): Account[] | undefined {
  return useLiveQuery(async () => {
    const row = await db.meta.get(KEY)
    return Array.isArray(row?.value) ? (row.value as Account[]) : []
  })
}

export async function saveAccount(a: Omit<Account, 'id'> & { id?: string }): Promise<string> {
  const id = a.id ?? `acc-${randomHex(3)}`
  await db.transaction('rw', db.meta, async () => {
    const row = await db.meta.get(KEY)
    const list = Array.isArray(row?.value) ? (row.value as Account[]) : []
    const next = list.some((x) => x.id === id) ? list.map((x) => (x.id === id ? { ...a, id } : x)) : [...list, { ...a, id }]
    await db.meta.put({ key: KEY, value: next })
    await touchSettings()
  })
  return id
}

export async function getLastAccountId(): Promise<string | null> {
  const row = await db.meta.get(LAST)
  return typeof row?.value === 'string' ? row.value : null
}

export async function setLastAccountId(id: string | null): Promise<void> {
  await db.meta.put({ key: LAST, value: id })
}
