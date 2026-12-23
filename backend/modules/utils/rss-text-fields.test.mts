import { describe, expect, it } from 'vitest'
import { visibleRssText } from './rss-text-fields.mts'

describe('visibleRssText', () => {
  it('keeps image descriptions in text order and decodes entities once', () => {
    expect(
      visibleRssText(`<p>Start<IMG title='A > B' ALT="Tom &amp; Jerry"/><img alt='End'></p>`),
    ).toBe('Start Tom & Jerry End')
  })
})
