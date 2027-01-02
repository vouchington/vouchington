import { describe, expect, it } from 'vitest'
import { createRequest } from '@voucha/test-helpers/api/server'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import { copyrightConfig } from '@services/copyright-notices/config'
import { postContentLimitsConfig } from '@services/post-content-limits'
import { readerConfig } from '@services/rss-feed-items/reader-limits'
import { userProductLimitsConfig } from '@services/user-product-limits'

describe('GET /api/v1/content-limits', () => {
  it('returns the configured content caps with public cache eligibility', async () => {
    const restorePosts = overrideDynamicConfigFieldsForTest(postContentLimitsConfig, {
      post_images_max: 7,
      post_markdown_max_length: 5_000,
      review_experience_links_max_items: 12,
    })
    const restoreCopyright = overrideDynamicConfigFieldsForTest(copyrightConfig, {
      claimantTargetsMax: 9,
    })
    const restoreUsers = overrideDynamicConfigFieldsForTest(userProductLimitsConfig, {
      follower_distribution_recipients_max: 11,
    })
    const reader = {
      empty_page_limit: 1,
      inline_page_size: 3,
      compact_page_size: 7,
      read_batch_size: 9,
      read_delay_ms: 11,
      scroll_window_ms: 13,
      max_jump_percent: 17,
    }
    const restoreReader = overrideDynamicConfigFieldsForTest(readerConfig, reader)
    try {
      const response = await createRequest().get('/api/v1/content-limits').expect(200)
      expect(response.headers['cache-control']).toBe('public')
      expect(response.body).toEqual({
        post_images_max: 7,
        post_markdown_max_length: 5_000,
        review_experience_links_max_items: 12,
        copyright_claimant_targets_max: 9,
        follower_distribution_note_max: 500,
        follower_distribution_recipients_max: 11,
        reader,
      })
    } finally {
      restorePosts()
      restoreCopyright()
      restoreUsers()
      restoreReader()
    }
    const restored = await createRequest().get('/api/v1/content-limits').expect(200)
    expect(restored.body.reader).toEqual({
      empty_page_limit: 5,
      inline_page_size: 10,
      compact_page_size: 25,
      read_batch_size: 25,
      read_delay_ms: 200,
      scroll_window_ms: 800,
      max_jump_percent: 150,
    })
  })
})
