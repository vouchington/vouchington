import { describe, expect, it } from 'vitest'
import requestContracts from '../../api-contracts/v1/request-contracts.json' with { type: 'json' }
import { REVIEW_EXPERIENCE_LINK_MAX } from './post-content-limits.mts'

describe('review experience link limit', () => {
  it.each([
    'POST:/api/v1/posts',
    'POST:/api/v1/communities/:idOrSlug/posts',
    'PATCH:/api/v1/posts/:idOrSlug',
  ] as const)('matches the public request contract for %s', operation => {
    const { properties } = requestContracts.operations[operation].body
    expect(properties.review_experience_ids.maxItems).toBe(REVIEW_EXPERIENCE_LINK_MAX)
  })
})
