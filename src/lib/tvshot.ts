// Скрин TradingView по ссылке «Поделиться → Скопировать ссылку» (tradingview.com/x/ID/).
// Картинка лежит на s3.tradingview.com в полном разрешении; S3 отдаёт её с CORS «*».
import { tr } from './i18n'

const LINK_RE = /tradingview\.com\/(?:x\/|snapshots\/[0-9a-z]\/)([0-9A-Za-z]{6,})/

/** ID снимка из ссылки или null. */
export function tvShotId(text: string): string | null {
  return text.match(LINK_RE)?.[1] ?? null
}

/** Все ID снимков в тексте, без повторов. */
export function tvShotIds(text: string): string[] {
  return [...new Set([...text.matchAll(new RegExp(LINK_RE, 'g'))].map((m) => m[1]))]
}

export const tvShotUrl = (id: string) => `https://s3.tradingview.com/snapshots/${id[0].toLowerCase()}/${id}.png`

export async function fetchTvShot(id: string): Promise<Blob> {
  const res = await fetch(tvShotUrl(id))
  if (!res.ok) throw new Error(tr('TradingView ответил {0}', res.status))
  const blob = await res.blob()
  if (!blob.type.startsWith('image/')) throw new Error(tr('По ссылке не картинка'))
  return blob
}
