import 'fake-indexeddb/auto'
import { strToU8, zipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import { restoreFromZip } from '../src/lib/backup'
import { db } from '../src/lib/db'
import { kindOf, parseRecord } from '../src/lib/files'
import { DEFAULT_WORKSPACE, journalOf, tradingAge, WORKSPACE_KEY } from '../src/lib/workspace'

describe('рабочее пространство', () => {
  it('стаж с 22.09.2025', () => {
    expect(tradingAge('2025-09-22T00:00:00', new Date('2026-12-03T18:00:00')).text).toBe('1 г 2 мес 11 дн')
    expect(tradingAge('2025-09-22T00:00:00', new Date('2025-09-25T01:00:00')).text).toBe('3 дн')
  })

  it('сделка без журнала — в Live', () => {
    expect(journalOf({})).toBe('live')
    expect(journalOf({ journalId: null })).toBe('live')
    expect(journalOf({ journalId: 'backtest' })).toBe('backtest')
  })

  it('workspace.json читается и откатывается вместе с версией', async () => {
    const text = JSON.stringify({ ...DEFAULT_WORKSPACE, risk: { rules: [{ label: 'RR', value: '2' }] } })
    expect(kindOf('workspace.json')).toBe('workspace')
    expect(parseRecord('workspace.json', text)).not.toBeNull()
    await restoreFromZip(zipSync({ 'workspace.json': strToU8(text) }))
    const w = (await db.meta.get(WORKSPACE_KEY))?.value as typeof DEFAULT_WORKSPACE
    expect(w.risk.rules[0].value).toBe('2')
  })
})
