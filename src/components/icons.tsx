import type { Route } from '../lib/route'

// Один набор: 20×20, штрих 1.6, скруглённые концы.
const PATHS: Partial<Record<Route['name'], string>> = {
  log: 'M5 4h10M5 8h10M5 12h6M5 16h4',
  dashboard: 'M3 16 7.5 10l3 3L17 5M13 5h4v4',
  calendar: 'M4 6.5h12M4 5h12v11H4zM7.5 3v3M12.5 3v3',
  replay: 'M5 4.5v11l9-5.5z',
  history: 'M3.5 10a6.5 6.5 0 1 0 2-4.7M3.5 3.5v3h3M10 6.5V10l2.5 1.5',
  setup: 'M4 5h12M4 10h12M4 15h12M13 3.5v3M7 8.5v3M11 13.5v3',
  risk: 'M10 3l6 2.5V10c0 3.5-2.6 6.2-6 7-3.4-.8-6-3.5-6-7V5.5zM10 7.5v3.5M10 13.5v.01',
  settings: 'M4 6h7M15 6h1M4 14h1M9 14h7M13 4v4M7 12v4',
}

export function NavIcon({ name }: { name: Route['name'] }) {
  const d = PATHS[name]
  if (!d) return null
  return (
    <svg viewBox="0 0 20 20" width="20" height="20" aria-hidden="true">
      <path d={d} fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

export function PlusIcon() {
  return (
    <svg viewBox="0 0 20 20" width="20" height="20" aria-hidden="true">
      <path d="M10 4v12M4 10h12" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
    </svg>
  )
}
