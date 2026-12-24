import { describe, expect, it } from 'vitest'
import { mergeConfigs, type CrawlerHtmlToMarkdownOptions } from './html-to-md-config.mts'

describe('mergeConfigs', () => {
  it.each(['maxDepth', 'maxWorkPerByte'] as const)('lets the later %s win', key => {
    expect(mergeConfigs({ [key]: 10 }, { [key]: 20 }, {})[key]).toBe(20)
  })

  it.each(['maxDepth', 'maxWorkPerByte'] as const)('rejects a %s that is not a number', key => {
    const config = { [key]: '20' } as unknown as CrawlerHtmlToMarkdownOptions
    expect(() => mergeConfigs({}, config)).toThrow(new TypeError(`config.${key} must be a number`))
  })

  it('lets the later escapeText win', () => {
    expect(mergeConfigs({ escapeText: true }, { escapeText: false }, {}).escapeText).toBe(false)
  })
})
