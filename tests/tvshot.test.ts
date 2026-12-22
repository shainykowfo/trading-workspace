import { describe, expect, it } from 'vitest'
import { tvShotId, tvShotIds, tvShotUrl } from '../src/lib/tvshot'

describe('ссылка TradingView', () => {
  it('достаёт ID из ссылки и строит адрес картинки', () => {
    expect(tvShotId('https://www.tradingview.com/x/dv57nH7Z/')).toBe('dv57nH7Z')
    expect(tvShotId('https://s3.tradingview.com/snapshots/d/dv57nH7Z.png')).toBe('dv57nH7Z')
    expect(tvShotId('https://example.com/x/dv57nH7Z/')).toBeNull()
    expect(tvShotUrl('XR5crzOY')).toBe('https://s3.tradingview.com/snapshots/x/XR5crzOY.png')
  })
  it('несколько ссылок без повторов', () => {
    expect(tvShotIds('a tradingview.com/x/AAAAAA1/ b tradingview.com/x/BBBBBB2/ tradingview.com/x/AAAAAA1/')).toEqual(['AAAAAA1', 'BBBBBB2'])
  })
})
