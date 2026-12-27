import {
  deleteDynamicConfigFieldsForTest,
  overrideDynamicConfigFieldsForTest,
} from '../../test-helpers/dynamic-config.mts'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import requestContracts from '../../../api-contracts/v1/request-contracts.json' with { type: 'json' }
import { sentryCaptureExceptionMock } from '../../test-helpers/vitest.setup.sentry-mock.mts'

const captureException = sentryCaptureExceptionMock

vi.resetModules()

const {
  DEFAULT_POST_CONTENT_LIMITS,
  POST_CONTENT_LIMITS_MAX_VALUES,
  getPostContentLimitsConfig,
  postContentLimitsConfig,
} = await import('./config.mts')

describe('getPostContentLimitsConfig', () => {
  beforeEach(async () => {
    await postContentLimitsConfig.waitForInitialization()
    vi.clearAllMocks()
    deleteDynamicConfigFieldsForTest(
      postContentLimitsConfig,
      Object.keys(postContentLimitsConfig.fieldTypes),
    )
  })

  it('returns defaults when no fields are set', () => {
    expect(getPostContentLimitsConfig()).toEqual(DEFAULT_POST_CONTENT_LIMITS)
    expect(getPostContentLimitsConfig().review_experience_links_max_items).toBe(20)
    expect(captureException).not.toHaveBeenCalled()
  })

  it('applies valid overrides and keeps unset fields at their default', () => {
    overrideDynamicConfigFieldsForTest(postContentLimitsConfig, {
      experience_topic_ids_max_items: 7,
      review_experience_links_max_items: 25,
    })
    expect(getPostContentLimitsConfig()).toEqual({
      experience_topic_ids_max_items: 7,
      review_experience_links_max_items: 25,
      review_topic_ratings_max_items: 5,
      post_images_max: 20,
      post_markdown_max_length: 40_000,
    })
    expect(captureException).not.toHaveBeenCalled()
  })

  it.each([
    'POST:/api/v1/posts',
    'POST:/api/v1/communities/:idOrSlug/posts',
    'PATCH:/api/v1/posts/:idOrSlug',
  ] as const)('accepts the full configurable link range for %s', operation => {
    const { properties } = requestContracts.operations[operation].body
    expect(properties.review_experience_ids.maxItems).toBe(
      POST_CONTENT_LIMITS_MAX_VALUES.review_experience_links_max_items,
    )
  })

  it('keeps the default and reports when a defined field is below its minimum', () => {
    overrideDynamicConfigFieldsForTest(postContentLimitsConfig, {
      review_topic_ratings_max_items: 1,
    })
    expect(getPostContentLimitsConfig()).toEqual(DEFAULT_POST_CONTENT_LIMITS)
    expect(captureException).toHaveBeenCalledOnce()
  })
})
