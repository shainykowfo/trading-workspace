import { describe, expect, it } from 'vitest'
import { fromFile } from '../src/lib/profile'

describe('profile.json', () => {
  it('берёт известные поля и собирает задание коучу из строки', () => {
    const p = fromFile({ lang: 'ru', checklist: ['A'], coachTask: 'repo {0}: {1} {2}', extra: 1 } as never)
    expect(p.checklist).toEqual(['A'])
    expect(Object.keys(p).sort()).toEqual(['checklist', 'coachTask'])
    expect(p.coachTask?.('me/data', '$& list')).toBe('repo me/data: $& list {2}')
  })
  it('файла нет или поля пустые — остаются стандартные значения', () => {
    expect(fromFile(undefined)).toEqual({})
    expect(fromFile({ checklist: null } as never)).toEqual({})
  })
})
