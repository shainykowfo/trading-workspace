import { useLiveQuery } from 'dexie-react-hooks'
import { getConfig, getState, pendingCount } from './sync'

/** Состояние синка для значка и настроек; обновляется само при любой правке базы. */
export function useSyncInfo() {
  return useLiveQuery(async () => {
    const [cfg, state, pending] = await Promise.all([getConfig(), getState(), pendingCount()])
    return { cfg, state, pending }
  })
}
