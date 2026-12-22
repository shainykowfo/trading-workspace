import { tr } from '../lib/i18n'
import { useEffect, useState } from 'react'
import { getCurrentWindow } from '@tauri-apps/api/window'
import { isApp } from '../lib/backup'

/** Свой заголовок окна вместо системного: тот же фон, что у приложения, кнопки как в Windows 11. Только в приложении. */
export function TitleBar() {
  const [max, setMax] = useState(true)
  useEffect(() => {
    if (!isApp()) return
    const w = getCurrentWindow()
    void w.isMaximized().then(setMax)
    const un = w.onResized(() => void w.isMaximized().then(setMax))
    return () => void un.then((f) => f())
  }, [])
  if (!isApp()) return null
  const w = getCurrentWindow()
  const btn = 'grid h-full w-[46px] place-items-center text-faint transition-colors hover:bg-white/[0.06] hover:text-fg'
  return (
    <div data-tauri-drag-region className="fixed inset-x-0 top-0 z-[60] flex h-8 bg-ink items-stretch justify-end select-none">
      <button type="button" aria-label={tr('Свернуть')} className={btn} onClick={() => void w.minimize()} onDoubleClick={(e) => e.stopPropagation()}>
        <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
          <path d="M0 5.5h10" stroke="currentColor" />
        </svg>
      </button>
      <button type="button" aria-label={max ? tr('Восстановить') : tr('Развернуть')} className={btn} onClick={() => void w.toggleMaximize()} onDoubleClick={(e) => e.stopPropagation()}>
        {max ? (
          <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true" fill="none" stroke="currentColor">
            <path d="M2.5 2.5V.5h7v7h-2" />
            <rect x=".5" y="2.5" width="7" height="7" />
          </svg>
        ) : (
          <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true" fill="none" stroke="currentColor">
            <rect x=".5" y=".5" width="9" height="9" />
          </svg>
        )}
      </button>
      <button
        type="button"
        aria-label={tr('Закрыть')}
        className="grid h-full w-[46px] place-items-center text-faint transition-colors hover:bg-[#c42b1c] hover:text-white"
        onClick={() => void w.close()}
        onDoubleClick={(e) => e.stopPropagation()}
      >
        <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
          <path d="M.5.5l9 9M9.5.5l-9 9" stroke="currentColor" />
        </svg>
      </button>
    </div>
  )
}
