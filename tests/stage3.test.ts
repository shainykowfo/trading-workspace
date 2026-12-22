import 'fake-indexeddb/auto'
import { unzipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import { dayFromMarkdown, dayToMarkdown, saveDay } from '../src/lib/days'
import { buildZip } from '../src/lib/exportZip'
import { canonical, kindOf, parseReview } from '../src/lib/files'
import { gitSha, newer } from '../src/lib/sync'
import { openConfig, sealConfig } from '../src/lib/transfer'
import { db } from '../src/lib/db'

describe('этап 3', () => {
  it('canonical: порядок ключей не меняет байты', () => {
    expect(canonical({ b: 1, a: { d: 2, c: 3 } })).toBe(canonical({ a: { c: 3, d: 2 }, b: 1 }))
  })
  it('gitSha совпадает с git hash-object', async () => {
    // printf 'hello\n' | git hash-object --stdin
    expect(await gitSha('hello\n')).toBe('ce013625030ba8dba906f756967f9e9ca394464a')
  })
  it('LWW: updatedAt → rev → deviceId', () => {
    const a = { updatedAt: '2026-12-02T10:00:00Z', rev: 1, deviceId: 'dev-a' }
    expect(newer({ ...a, updatedAt: '2026-12-02T10:00:01Z' }, a)).toBe(true)
    expect(newer({ ...a, rev: 2 }, a)).toBe(true)
    expect(newer({ ...a, deviceId: 'dev-b' }, a)).toBe(true)
    expect(newer(a, { ...a, rev: 2 })).toBe(false)
  })
  it('день: markdown туда и обратно', () => {
    const d = { id: '2026-12-02', date: '2026-12-02', kind: 'day' as const, schema: 1 as const, createdAt: 'x', updatedAt: 'y', rev: 1, deviceId: 'd', deletedAt: null, dol: 'PDH', news: 'CPI 8:30', plan: 'iFVG\nпосле 9:45', summary: '', lesson: '' }
    expect(dayFromMarkdown(dayToMarkdown(d))).toEqual(d)
  })
  it('разбор коуча: шапка tradeUpdatedAt', () => {
    const r = parseReview('reviews/20261202-100000-abcdef.md', '---\ntradeUpdatedAt: 2026-12-02T15:00:00.000Z\n---\n# Разбор\nтекст', 'sha')
    expect(r).toMatchObject({ tradeId: '20261202-100000-abcdef', tradeUpdatedAt: '2026-12-02T15:00:00.000Z', markdown: '# Разбор\nтекст' })
  })
  it('пути файлов', () => {
    expect(kindOf('trades/2026/12/20261202-100000-abcdef.json')).toBe('trade')
    expect(kindOf('days/2026-12-02.md')).toBe('day')
    expect(kindOf('shots/2026/12/20261202-100000-abcdef_aa11bb.webp')).toBe('shot')
    expect(kindOf('README.md')).toBe('other')
  })
  it('QR-перенос: верный PIN открывает, неверный — нет', async () => {
    const cfg = { token: 'github_pat_test', repo: 'o/r', branch: 'main' }
    const code = await sealConfig(cfg, '123456')
    expect(await openConfig(`https://x/#/link/${code}`, '123456')).toEqual(cfg)
    await expect(openConfig(code, '000000')).rejects.toThrow('PIN')
  })
  it('ZIP содержит файлы в раскладке репо', async () => {
    await db.open()
    await saveDay('2026-12-02', { dol: 'PDH', news: '', plan: '', summary: '', lesson: '' })
    const files = unzipSync(new Uint8Array(await (await buildZip()).arrayBuffer()))
    expect(Object.keys(files)).toContain('days/2026-12-02.md')
  })
})
