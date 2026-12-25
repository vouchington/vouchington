import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock(
  import('../instance'),
  () =>
    ({
      clientApi: {
        put: vi.fn<VitestLooseMock>(),
        delete: vi.fn<VitestLooseMock>(),
        patch: vi.fn<VitestLooseMock>(),
        post: vi.fn<VitestLooseMock>(),
      },
    }) as unknown as typeof import('../instance'),
)

import {
  claimCommunityClassifierSlot,
  releaseCommunityClassifierSlot,
  recordCommunityAutomodFeedback,
} from '../community-automod'
import { clientApi } from '../instance'
const mockPost = vi.mocked(clientApi.post)

describe('community automod client', () => {
  afterEach(() => {
    vi.clearAllMocks()
  })

  it('claims or moves a slot using one PUT and releases it using DELETE', async () => {
    const path = '/api/v1/communities/my%2Fcommunity/classifier-slot'
    await claimCommunityClassifierSlot('my/community')
    expect(clientApi.put).toHaveBeenCalledWith(path, {})
    await claimCommunityClassifierSlot('my/community', 'source')
    expect(clientApi.put).toHaveBeenCalledWith(path, { from_community_slug: 'source' })
    await releaseCommunityClassifierSlot('my/community')
    expect(clientApi.delete).toHaveBeenCalledWith(path)
  })

  it('records community automod feedback with the source key in the body', async () => {
    mockPost.mockResolvedValueOnce({ applied_action: true })

    await expect(
      recordCommunityAutomodFeedback('test-community', 'openai_omni:post/id', {
        outcome: 'false_positive',
        action: 'reinstate',
        reason_code: 'allowed_content',
        note: 'Looks fine after review.',
      }),
    ).resolves.toEqual({ applied_action: true })

    expect(mockPost).toHaveBeenCalledWith(
      '/api/v1/communities/test-community/automod/recent-actions/feedback',
      {
        source_key: 'openai_omni:post/id',
        outcome: 'false_positive',
        action: 'reinstate',
        reason_code: 'allowed_content',
        note: 'Looks fine after review.',
      },
    )
  })
})
