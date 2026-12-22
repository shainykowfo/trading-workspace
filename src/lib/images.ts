import { tr } from './i18n'
export interface Compressed {
  blob: Blob
  ext: 'webp' | 'jpg'
  w: number
  h: number
}

// Скрины графиков читаются по мелким свечам и цифрам: держим до 3000 px и высокое качество.
const MAX = 3000
const Q = 0.92

function toBlob(canvas: HTMLCanvasElement, type: string, q: number): Promise<Blob | null> {
  return new Promise((res) => canvas.toBlob(res, type, q))
}

/** Ресайз до 3000 px по длинной стороне, WebP q0.92; если браузер не кодирует WebP — JPEG q0.92. */
export async function compressImage(file: Blob): Promise<Compressed> {
  const bmp = await createImageBitmap(file)
  const k = Math.min(1, MAX / Math.max(bmp.width, bmp.height))
  const w = Math.round(bmp.width * k)
  const h = Math.round(bmp.height * k)
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  canvas.getContext('2d')!.drawImage(bmp, 0, 0, w, h)
  bmp.close()
  const webp = await toBlob(canvas, 'image/webp', Q)
  if (webp && webp.type === 'image/webp') return { blob: webp, ext: 'webp', w, h }
  const jpg = await toBlob(canvas, 'image/jpeg', Q)
  if (!jpg) throw new Error(tr('Не удалось сжать картинку'))
  return { blob: jpg, ext: 'jpg', w, h }
}
