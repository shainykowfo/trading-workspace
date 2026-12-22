import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import { TitleBar } from './components/titleBar'
import { ConfirmHost } from './components/confirm'
import { isApp } from './lib/backup'
import { LANG } from './lib/i18n'
import { applyZoom } from './lib/zoom'
import { getDeviceId } from './lib/db'
import { loadSettings } from './lib/settings'
import { startAutoSync } from './lib/sync'

async function boot() {
  // Просим браузер не чистить базу (iOS чистит неиспользуемые сайты). Без HTTPS API может не быть.
  await navigator.storage?.persist?.().catch(() => false)
  document.documentElement.lang = LANG
  await getDeviceId()
  await loadSettings()
  applyZoom()
  // В приложении — свой заголовок окна 32 px (системный убран), вёрстка сдвигается на --tb.
  if (isApp()) document.documentElement.classList.add('app')
  if (import.meta.env.DEV) await (await import('./dev/seed')).seedIfEmpty()

  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <TitleBar />
      <App />
      <ConfirmHost />
    </StrictMode>,
  )
}

void boot().then(() => startAutoSync(() => location.reload()))
