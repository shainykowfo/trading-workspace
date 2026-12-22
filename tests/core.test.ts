import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import Ajv2020 from 'ajv/dist/2020'
import { describe, expect, it } from 'vitest'
import { isValidId, newId, recordPath, shotPath } from '../src/lib/ids'
import { DEFAULT_SETTINGS } from '../src/lib/settings'
import { isOutsideWindow, nyParts } from '../src/lib/time'
import type { JournalRecord } from '../src/types'

const schema = JSON.parse(readFileSync('schema/schema.json', 'utf8'))
const ajv = new Ajv2020({ allErrors: true })
ajv.addSchema(schema)
const validateRecord = ajv.getSchema('https://nym-journal/schema.json')!
const validateSettings = ajv.getSchema('https://nym-journal/schema.json#/$defs/settings')!

const FIX = 'fixtures/data'
function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n)
    return statSync(p).isDirectory() ? walk(p) : [p]
  })
}
const files = walk(FIX).filter((f) => f.endsWith('.json'))
const records = files.map((f) => ({
  file: relative(FIX, f).split(sep).join('/'),
  rec: JSON.parse(readFileSync(f, 'utf8')) as JournalRecord,
}))

describe('schema.json', () => {
  it('все тестовые записи проходят схему', () => {
    expect(records.length).toBeGreaterThanOrEqual(8)
    for (const { file, rec } of records) {
      const ok = validateRecord(rec)
      expect(ok, `${file}: ${ajv.errorsText(validateRecord.errors)}`).toBe(true)
    }
  })

  it('настройки по умолчанию проходят схему', () => {
    expect(validateSettings(DEFAULT_SETTINGS), ajv.errorsText(validateSettings.errors)).toBe(true)
  })

  it('лишнее поле и дробные центы — отказ', () => {
    const t = records.find((x) => x.rec.kind === 'trade')!.rec
    expect(validateRecord({ ...t, extra: 1 })).toBe(false)
    expect(validateRecord({ ...t, pnlCents: 10.5 })).toBe(false)
  })
})

describe('пути и id', () => {
  it('путь файла строится только из id', () => {
    for (const { file, rec } of records) expect(recordPath(rec)).toBe(file)
  })

  it('newId берёт дату и время по NY', () => {
    const id = newId('2026-11-24T15:00:00Z')
    expect(isValidId(id)).toBe(true)
    expect(id.startsWith('20261124-100000-')).toBe(true)
    expect(newId('2026-10-28T13:35:00Z').startsWith('20261028-093500-')).toBe(true)
  })

  it('путь скриншота', () => {
    expect(shotPath('20261124-100000-a1b2c3', 'ff00aa')).toBe('shots/2026/11/20261124-100000-a1b2c3_ff00aa.webp')
  })
})

describe('время NY', () => {
  it('зимнее и летнее время', () => {
    expect(nyParts('2026-11-24T15:00:00Z')).toMatchObject({ date: '2026-11-24', time: '10:00' })
    expect(nyParts('2026-10-28T13:35:00Z')).toMatchObject({ date: '2026-10-28', time: '09:35' })
    // поздний выход по UTC — ещё тот же день по NY
    expect(nyParts('2026-12-02T03:30:00Z').date).toBe('2026-12-01')
  })

  it('окно 9:30–11:00 включительно', () => {
    const w = DEFAULT_SETTINGS.window
    expect(isOutsideWindow('2026-11-24T14:30:00Z', w)).toBe(false)
    expect(isOutsideWindow('2026-11-24T16:00:00Z', w)).toBe(false)
    expect(isOutsideWindow('2026-11-24T14:29:00Z', w)).toBe(true)
    expect(isOutsideWindow('2026-11-24T16:01:00Z', w)).toBe(true)
  })

  it('флаг вне окна в тестовых сделках совпадает с расчётом', () => {
    for (const { rec } of records) {
      if (rec.kind !== 'trade') continue
      expect(rec.outsideWindow, rec.id).toBe(isOutsideWindow(rec.entryAt, DEFAULT_SETTINGS.window))
      expect(newId(rec.entryAt).slice(0, 15), rec.id).toBe(rec.id.slice(0, 15))
    }
  })
})
