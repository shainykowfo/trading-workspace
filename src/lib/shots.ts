import { tr } from './i18n'
import { useLiveQuery } from 'dexie-react-hooks'
import { useEffect, useState } from 'react'
import type { ShotKind } from '../types'
import { db } from './db'
import { ensureShot } from './sync'

export const SHOT_KINDS: { kind: ShotKind; label: string; hint: string }[] = [
  { kind: 'execution', label: tr('Исполнение'), hint: tr('Вход, стоп, тейк на 1m/30s') },
  { kind: 'context', label: tr('Контекст'), hint: tr('HTF: DOL, FVG, ликвидность') },
  { kind: 'news', label: tr('Новости'), hint: tr('Календарь, red news') },
  { kind: 'other', label: tr('Другое'), hint: tr('ES, стакан, что угодно') },
]

/** Blob → object URL с очисткой. */
function useBlobUrl(blob: Blob | undefined): string | undefined {
  const [url, setUrl] = useState<string>()
  useEffect(() => {
    if (!blob) return
    // object URL — внешний ресурс: создать и освободить можно только в эффекте
    const u = URL.createObjectURL(blob)
    // oxlint-disable-next-line react/set-state-in-effect
    setUrl(u)
    return () => URL.revokeObjectURL(u)
  }, [blob])
  return blob ? url : undefined
}

export function useShotSrc(path: string | undefined, fresh?: Blob): string | undefined {
  const stored = useLiveQuery(() => (path && !fresh ? db.shots.get(path) : undefined), [path, fresh])
  // Старого скриншота нет на телефоне — скачать из репо при открытии.
  useEffect(() => {
    if (path && !fresh) void ensureShot(path).catch(() => {})
  }, [path, fresh])
  return useBlobUrl(fresh ?? stored?.blob)
}

