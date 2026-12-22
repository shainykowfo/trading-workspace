import { LOCALE } from './i18n'
export const NY = 'America/New_York'

const fmt = new Intl.DateTimeFormat('en-CA', {
  timeZone: NY,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
})

export interface NyParts {
  /** YYYY-MM-DD по NY */
  date: string
  /** HH:MM по NY */
  time: string
  /** HHMMSS по NY */
  hms: string
}

export function nyParts(iso: string | number | Date): NyParts {
  const p = Object.fromEntries(fmt.formatToParts(new Date(iso)).map((x) => [x.type, x.value]))
  return {
    date: `${p.year}-${p.month}-${p.day}`,
    time: `${p.hour}:${p.minute}`,
    hms: `${p.hour}${p.minute}${p.second}`,
  }
}

function nyWallAsUtcMs(ms: number): number {
  const p = Object.fromEntries(fmt.formatToParts(new Date(ms)).map((x) => [x.type, x.value]))
  return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second)
}

/** Дата и время по NY (как на часах в Нью-Йорке) → ISO UTC. Учитывает летнее время. */
export function nyToUtc(date: string, time: string): string {
  const [y, m, d] = date.split('-').map(Number)
  const [h, mi] = time.split(':').map(Number)
  const wall = Date.UTC(y, m - 1, d, h, mi)
  let t = wall - (nyWallAsUtcMs(wall) - wall)
  t = wall - (nyWallAsUtcMs(t) - t)
  return new Date(t).toISOString().replace('.000Z', 'Z')
}

/** Вход вне окна (границы включительно: 9:30 и 11:00 — внутри). */
export function isOutsideWindow(entryAt: string, window: { start: string; end: string }): boolean {
  const t = nyParts(entryAt).time
  return t < window.start || t > window.end
}

export function nowIso(): string {
  return new Date().toISOString().replace(/\.\d{3}Z$/, 'Z')
}

const dayFmt = new Intl.DateTimeFormat(LOCALE, { weekday: 'short', day: 'numeric', month: 'long' })

/** «пн, 24 ноября» для даты YYYY-MM-DD (сама дата, без сдвига поясов). */
export function dayLabel(date: string): string {
  const [y, m, d] = date.split('-').map(Number)
  return dayFmt.format(new Date(y, m - 1, d))
}

export function todayNy(): string {
  return nyParts(Date.now()).date
}
