// Обновления приложения: Rust скачивает новую версию из GitHub Releases, здесь — только состояние и кнопка.
import { useEffect, useState } from 'react'
import { isApp } from './backup'

export interface UpdateStatus {
  enabled: boolean
  current: string
  state: 'idle' | 'checking' | 'latest' | 'downloading' | 'ready' | 'error'
  version: string | null
  error: string | null
}

async function call<T>(cmd: string): Promise<T> {
  const { invoke } = await import('@tauri-apps/api/core')
  return invoke<T>(cmd)
}

export const checkUpdate = () => call<void>('update_check')
/** Поставить скачанную версию и открыть приложение снова. */
export const installUpdate = () => call<void>('update_install')

export function useUpdate(): UpdateStatus | null {
  const [status, setStatus] = useState<UpdateStatus | null>(null)
  useEffect(() => {
    if (!isApp()) return
    let off = false
    let un: (() => void) | undefined
    void (async () => {
      const { listen } = await import('@tauri-apps/api/event')
      const stop = await listen<UpdateStatus>('update-status', (e) => setStatus(e.payload))
      if (off) return stop()
      un = stop
      setStatus(await call<UpdateStatus>('update_status'))
    })().catch(() => undefined)
    return () => {
      off = true
      un?.()
    }
  }, [])
  return status
}
