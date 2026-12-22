import { tr } from '../lib/i18n'
import { useEffect, useState } from 'react'
import { Button } from './ui'

type Ask = { text: string; ok: string; danger: boolean; done: (v: boolean) => void }
let show: ((a: Ask) => void) | null = null

/** Замена window.confirm: диалог в стиле приложения. Возвращает true, если пользователь подтвердил. */
export function askConfirm(text: string, ok = tr('Да'), danger = true): Promise<boolean> {
  if (!show) return Promise.resolve(window.confirm(text))
  return new Promise((done) => show!({ text, ok, danger, done }))
}

export function ConfirmHost() {
  const [a, setA] = useState<Ask | null>(null)
  useEffect(() => {
    show = (x) => setA(x)
    return () => {
      show = null
    }
  }, [])
  useEffect(() => {
    if (!a) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        e.stopPropagation()
        close(false)
      } else if (e.key === 'Enter') {
        e.preventDefault()
        e.stopPropagation()
        close(true)
      }
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  })
  const close = (v: boolean) => {
    a?.done(v)
    setA(null)
  }
  if (!a) return null
  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/60 p-4" onMouseDown={() => close(false)} role="presentation">
      <div
        role="alertdialog"
        aria-modal="true"
        className="w-full max-w-[380px] rounded-[14px] border border-white/10 bg-panel p-5 shadow-2xl"
        onMouseDown={(e) => e.stopPropagation()}
      >
        <p className="text-sm leading-relaxed text-fg">{a.text}</p>
        <div className="mt-5 flex justify-end gap-2">
          <Button onClick={() => close(false)}>{tr('Отмена')}</Button>
          <Button kind={a.danger ? 'danger' : 'primary'} onClick={() => close(true)}>
            {a.ok}
          </Button>
        </div>
      </div>
    </div>
  )
}
