import { tr } from '../lib/i18n'
import { useEffect, useEffectEvent, useRef, useState, type Dispatch, type SetStateAction } from 'react'
import { SHOT_KINDS, useShotSrc } from '../lib/shots'
import { compressImage } from '../lib/images'
import { fetchTvShot, tvShotIds } from '../lib/tvshot'
import { newShotId, type DraftShot } from '../lib/repo'
import type { ShotKind } from '../types'

export { SHOT_KINDS }


export function ShotImage({
  path,
  fresh,
  alt,
  className,
  w = 1600,
  h = 900,
}: {
  path?: string
  fresh?: Blob
  alt: string
  className?: string
  w?: number
  h?: number
}) {
  const src = useShotSrc(path, fresh)
  return src ? (
    <img src={src} alt={alt} width={w} height={h} loading="lazy" decoding="async" className={className} draggable={false} />
  ) : (
    <div className={`${className ?? ''} grid place-items-center bg-raised text-xs text-faint`}>{tr('нет файла')}</div>
  )
}

export function ShotPicker({ drafts, setDrafts }: { drafts: DraftShot[]; setDrafts: Dispatch<SetStateAction<DraftShot[]>> }) {
  const [active, setActive] = useState<ShotKind>(() => SHOT_KINDS.find((k) => !drafts.some((d) => d.kind === k.kind))?.kind ?? 'execution')
  const [busy, setBusy] = useState(0)
  const [error, setError] = useState<string | null>(null)
  const fileRef = useRef<HTMLInputElement>(null)

  const add = async (files: Blob[], kind: ShotKind) => {
    const images = files.filter((f) => f.type.startsWith('image/'))
    if (!images.length) return
    setError(null)
    setBusy((n) => n + images.length)
    for (const f of images) {
      try {
        const fresh = await compressImage(f)
        setDrafts((d) => [...d, { id: newShotId(), kind, fresh, w: fresh.w, h: fresh.h }])
      } catch {
        setError(tr('Эту картинку не получилось открыть. Попробуй PNG или JPG.'))
      } finally {
        setBusy((n) => n - 1)
      }
    }
  }
  const [link, setLink] = useState('')
  const fromLinks = async (text: string, kind: ShotKind) => {
    const ids = tvShotIds(text)
    if (!ids.length) {
      setError(tr('Это не ссылка TradingView. Нужна вида tradingview.com/x/AbCd1234/'))
      return false
    }
    setError(null)
    setBusy((n) => n + ids.length)
    const blobs: Blob[] = []
    for (const id of ids) {
      try {
        blobs.push(await fetchTvShot(id))
      } catch {
        setError(tr('Скрин TradingView не скачался. Проверь ссылку и интернет.'))
      } finally {
        setBusy((n) => n - 1)
      }
    }
    await add(blobs, kind)
    return blobs.length > 0
  }
  const onPasteImages = useEffectEvent((files: Blob[]) => void add(files, active))
  const onPasteLink = useEffectEvent((text: string) => void fromLinks(text, active))

  // Ctrl+V на ПК: картинка из буфера идёт в выбранный тип.
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const files = Array.from(e.clipboardData?.files ?? [])
      if (files.some((f) => f.type.startsWith('image/'))) {
        e.preventDefault()
        onPasteImages(files)
        return
      }
      // Ссылка TradingView вне полей ввода — сразу скачать скрин; в заметки текст вставляется как обычно.
      const text = e.clipboardData?.getData('text') ?? ''
      const target = e.target as HTMLElement | null
      if (target?.closest('input, textarea, [contenteditable="true"]') || !tvShotIds(text).length) return
      e.preventDefault()
      onPasteLink(text)
    }
    window.addEventListener('paste', onPaste)
    return () => window.removeEventListener('paste', onPaste)
  }, [])

  const remove = (id: string) => setDrafts((d) => d.filter((x) => x.id !== id))

  return (
    <div
      className="space-y-4"
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault()
        void add(Array.from(e.dataTransfer.files), active)
      }}
    >
      <div role="tablist" aria-label={tr('Тип скриншота')} className="grid grid-cols-2 gap-1.5">
        {SHOT_KINDS.map((k) => {
          const count = drafts.filter((d) => d.kind === k.kind).length
          const on = active === k.kind
          return (
            <button
              key={k.kind}
              type="button"
              role="tab"
              aria-selected={on}
              onClick={() => setActive(k.kind)}
              className={`min-h-14 rounded-[10px] px-3 py-2 text-left transition-colors ${
                on ? 'bg-white/[0.08] shadow-[inset_0_0_0_1px_rgb(255_255_255/0.14)]' : 'bg-white/[0.02] shadow-[inset_0_0_0_1px_rgb(255_255_255/0.05)] hover:bg-white/[0.05]'
              }`}
            >
              <span className="flex items-center justify-between text-sm font-medium">
                {k.label}
                {count ? <span className="num text-xs text-fg">{count}</span> : null}
              </span>
              <span className="block text-xs text-faint">{k.hint}</span>
            </button>
          )
        })}
      </div>

      <button
        type="button"
        onClick={() => fileRef.current?.click()}
        className="flex min-h-28 w-full flex-col items-center justify-center gap-1 rounded-[10px] border border-dashed border-white/15 text-sm text-mute transition-colors hover:border-accent/60 hover:text-fg"
      >
        <span className="text-fg">{tr('Добавить в «')}{SHOT_KINDS.find((k) => k.kind === active)!.label}»</span>
        <span className="text-xs text-faint">{tr('Галерея или камера · на ПК — Ctrl+V или перетащить')}</span>
      </button>
      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault()
          void fromLinks(link, active).then((ok) => ok && setLink(''))
        }}
      >
        <input
          type="url"
          inputMode="url"
          autoComplete="off"
          aria-label={tr('Ссылка TradingView')}
          placeholder={tr('Ссылка TradingView: tradingview.com/x/…')}
          value={link}
          onChange={(e) => setLink(e.target.value)}
          onPaste={(e) => {
            const text = e.clipboardData.getData('text')
            if (!tvShotIds(text).length) return
            e.preventDefault()
            void fromLinks(text, active).then((ok) => !ok && setLink(text))
          }}
          className="min-h-11 min-w-0 flex-1 rounded-[10px] border border-control bg-panel px-3 text-sm placeholder:text-faint focus:border-mute"
        />
        <button type="submit" disabled={!link.trim()} className="min-h-11 shrink-0 rounded-[10px] border border-control px-3 text-sm text-mute hover:text-fg disabled:opacity-40">
          {tr('Скачать')}
        </button>
      </form>
      <input
        ref={fileRef}
        type="file"
        accept="image/*"
        multiple
        hidden
        onChange={(e) => {
          void add(Array.from(e.target.files ?? []), active)
          e.target.value = ''
        }}
      />

      {busy > 0 ? <p className="text-sm text-mute">{tr('Загружаю ')}{busy}…</p> : null}
      {error ? <p className="text-sm text-loss">{error}</p> : null}

      {drafts.length > 0 ? (
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          {drafts.map((d) => (
            <li key={d.id} className="relative overflow-hidden rounded-[10px] bg-panel">
              <ShotImage path={d.path} fresh={d.fresh?.blob} w={d.w} h={d.h} alt={SHOT_KINDS.find((k) => k.kind === d.kind)!.label} className="aspect-video w-full object-cover" />
              <span className="absolute bottom-1.5 left-1.5 rounded-md bg-ink/85 px-1.5 py-0.5 text-xs">
                {SHOT_KINDS.find((k) => k.kind === d.kind)!.label}
              </span>
              <button
                type="button"
                onClick={() => remove(d.id)}
                aria-label={tr('Убрать скриншот')}
                className="absolute top-1 right-1 grid size-9 place-items-center rounded-full bg-ink/85 text-mute hover:text-loss"
              ><svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M4 4l8 8M12 4l-8 8" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" /></svg></button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  )
}
