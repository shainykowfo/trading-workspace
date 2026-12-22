// Масштаб интерфейса (Настройки → Вид), хранится в localStorage этого устройства.
// В приложении — zoom самого WebView2 (как Ctrl+колесо: вёрстка по высоте окна не ломается), в браузере — CSS zoom.
import { isApp } from './backup'

export const ZOOMS = [0.9, 1, 1.1, 1.25] as const
const KEY = 'tj.zoom'

export function getZoom(): number {
  const v = Number(localStorage.getItem(KEY))
  return (ZOOMS as readonly number[]).includes(v) ? v : 1
}

export function setZoom(v: number) {
  localStorage.setItem(KEY, String(v))
  applyZoom()
}

export function applyZoom() {
  const z = getZoom()
  if (isApp()) {
    void import('@tauri-apps/api/webview').then(({ getCurrentWebview }) => getCurrentWebview().setZoom(z)).catch(() => undefined)
    return
  }
  document.documentElement.style.setProperty('zoom', z === 1 ? '' : String(z))
}
