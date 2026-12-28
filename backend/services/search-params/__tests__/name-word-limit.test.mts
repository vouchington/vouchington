import { describe, expect, it } from 'vitest'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import { searchParamsConfig } from '../config.mts'
import { assertNameSearchWordLimit, isNameSearchTooLong } from '../name-word-limit.mts'
import { parseTopicsSearchParams } from '../parse-topics.mts'
import { parseRssFeedsSearchParams } from '../parse-rss-feeds.mts'
import { resolveCommunityHashtagQuery } from '../community-hashtag-query.mts'

const words = (count: number) => Array.from({ length: count }, (_, i) => `word${i}`).join(' ')

describe('name search word limit', () => {
  it('accepts 16 words and rejects 17 words with NAME_SEARCH_TOO_LONG', () => {
    expect(isNameSearchTooLong(words(16))).toBe(false)
    expect(() => assertNameSearchWordLimit(words(16))).not.toThrow()
    expect(isNameSearchTooLong(words(17))).toBe(true)
    expect(() => assertNameSearchWordLimit(words(17))).toThrow(
      expect.objectContaining({
        status: 422,
        code: 'NAME_SEARCH_TOO_LONG',
        limit: 16,
      }),
    )
  })

  it('enforces a lowered max_name_words override and excludes hashtags from the word count', async () => {
    const restore = overrideDynamicConfigFieldsForTest(searchParamsConfig, {
      max_name_words: 2,
    })
    try {
      await expect(parseTopicsSearchParams({ q: words(3) })).rejects.toMatchObject({
        status: 422,
        code: 'NAME_SEARCH_TOO_LONG',
        limit: 2,
      })
      await expect(parseRssFeedsSearchParams({ q: words(3) })).rejects.toMatchObject({
        status: 422,
        code: 'NAME_SEARCH_TOO_LONG',
        limit: 2,
      })
      await expect(resolveCommunityHashtagQuery(words(3))).rejects.toMatchObject({
        status: 422,
        code: 'NAME_SEARCH_TOO_LONG',
        limit: 2,
      })
      const topicResult = await parseTopicsSearchParams({ q: `#tag1 word0 word1` })
      expect(topicResult.searchOptions.text_search_query).toBe('word0 word1')
    } finally {
      restore()
    }
  })
})
