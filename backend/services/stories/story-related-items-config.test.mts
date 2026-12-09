import { describe, it, expect } from 'vitest'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import {
  getStoryRelatedItemsConfig,
  storyRelatedItemsConfig,
} from './story-related-items-config.mts'

const defaultStoryRelatedItemsConfig = {
  preview_limit: 3,
  feed_expansion_limit: 3,
  feed_expansion_window_pages: 1,
  feed_expansion_window_scan_limit: 500,
}

describe('story related items config', () => {
  it('defaults to three and reads bounded preview overrides', () => {
    expect(getStoryRelatedItemsConfig()).toEqual(defaultStoryRelatedItemsConfig)
    for (const preview_limit of [1, 2, 3]) {
      const restore = overrideDynamicConfigFieldsForTest(storyRelatedItemsConfig, { preview_limit })
      try {
        expect(getStoryRelatedItemsConfig()).toEqual({
          ...defaultStoryRelatedItemsConfig,
          preview_limit,
        })
      } finally {
        restore()
      }
    }
  })

  it.each([0, 1.5, 4])('falls back for invalid runtime preview limit %s', preview_limit => {
    const restore = overrideDynamicConfigFieldsForTest(storyRelatedItemsConfig, { preview_limit })
    try {
      expect(getStoryRelatedItemsConfig()).toEqual(defaultStoryRelatedItemsConfig)
    } finally {
      restore()
    }
  })

  it('allows a zero feed expansion limit and bounds the window pages', () => {
    const restore = overrideDynamicConfigFieldsForTest(storyRelatedItemsConfig, {
      feed_expansion_limit: 0,
      feed_expansion_window_pages: 10,
      feed_expansion_window_scan_limit: 5000,
    })
    try {
      expect(getStoryRelatedItemsConfig()).toEqual({
        ...defaultStoryRelatedItemsConfig,
        feed_expansion_limit: 0,
        feed_expansion_window_pages: 10,
        feed_expansion_window_scan_limit: 5000,
      })
    } finally {
      restore()
    }
    const invalidFields: Record<string, number>[] = [
      { feed_expansion_limit: -1 },
      { feed_expansion_limit: 11 },
      { feed_expansion_window_pages: 0 },
      { feed_expansion_window_pages: 11 },
      { feed_expansion_window_scan_limit: 0 },
      { feed_expansion_window_scan_limit: 5001 },
    ]
    for (const invalid of invalidFields) {
      const restoreInvalid = overrideDynamicConfigFieldsForTest(storyRelatedItemsConfig, invalid)
      try {
        expect(getStoryRelatedItemsConfig()).toEqual(defaultStoryRelatedItemsConfig)
      } finally {
        restoreInvalid()
      }
    }
  })
})
