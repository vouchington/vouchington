import { describe, expect, it } from 'vitest'
import { buildPostSearchCtes } from '../services/posts/search/query-builder/ctes.mts'

describe('post search exclusions', () => {
  it('skips the user mute lookup for a single author while retaining topic and block filters', () => {
    const viewerId = '123e4567-e89b-12d3-a456-426614174000'
    const ctes = buildPostSearchCtes({
      exclude_for_user_id: viewerId,
      user_id: '123e4567-e89b-12d3-a456-426614174001',
      hasSemanticSearch: false,
      hasTextSearch: false,
    })
    const query = ctes.map(cte => cte.text).join(', ')
    expect(query).toContain('relation__user__block__user')
    expect(query).not.toContain('relation__user__mute__user')
    expect(query).toContain('relation__user__mute__topic')
    expect(query).toContain('relation__user__block__topic')
  })
})
