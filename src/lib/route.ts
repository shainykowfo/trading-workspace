import { useSyncExternalStore } from 'react'

export type Route =
  | { name: 'log'; filter?: string }
  | { name: 'dashboard' }
  | { name: 'calendar' }
  | { name: 'replay' }
  | { name: 'settings' }
  | { name: 'history' }
  | { name: 'setup' }
  | { name: 'risk' }
  | { name: 'add' }
  | { name: 'edit'; id: string }
  | { name: 'trade'; id: string }
  | { name: 'add-missed' }
  | { name: 'import' }
  | { name: 'edit-missed'; id: string }
  | { name: 'day'; date: string }
  | { name: 'link'; code: string }

export function parseHash(hash: string): Route {
  const [a, b] = hash.replace(/^#\/?/, '').split('/')
  switch (a) {
    case 'dashboard':
    case 'calendar':
    case 'replay':
    case 'settings':
    case 'history':
    case 'setup':
    case 'risk':
    case 'add':
    case 'add-missed':
    case 'import':
      return { name: a }
    case 'edit':
    case 'trade':
    case 'edit-missed':
      return b ? { name: a, id: b } : { name: 'log' }
    case 'link':
      return b ? { name: 'link', code: b } : { name: 'settings' }
    case 'day':
      return b && /^\d{4}-\d{2}-\d{2}$/.test(b) ? { name: 'day', date: b } : { name: 'log' }
    case 'log':
      return { name: 'log', filter: b }
    default:
      return { name: 'log' }
  }
}

function subscribe(cb: () => void) {
  window.addEventListener('hashchange', cb)
  return () => window.removeEventListener('hashchange', cb)
}

const getHash = () => window.location.hash

export function useRoute(): Route {
  return parseHash(useSyncExternalStore(subscribe, getHash))
}

export function go(path: string) {
  window.location.hash = path
}

/** Назад, если пришли из приложения; иначе — в журнал. */
export function back(fallback = '#/') {
  if (window.history.length > 1) window.history.back()
  else go(fallback)
}
