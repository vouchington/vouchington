import { randomUUID } from 'node:crypto'
import { describe, expect, it, vi } from 'vitest'
import {
  createTestUser,
  insertTestCommunity,
  insertTestCommunityPostReview,
  insertTestPost,
  softDeleteUser,
} from '@voucha/test-helpers'
import { captureScopedTestQueries } from '@voucha/test-helpers/query-capture'
import { getCommunityMetricsCached } from '@services/communities/metrics-cached'
import { hashCapturedPublicationKeys } from '@services/post-publication/captured-keys'
import { processApplyPostPublicationEffects } from './direct-effects.mts'

describe('community metrics after publication effects', () => {
  it('evicts a community the capture could not name, from the live post', async () => {
    const author = await createTestUser()
    const community = await insertTestCommunity({ createdById: author.id })
    const postId = await insertTestPost({
      title: `Effects metrics ${randomUUID()}`,
      slug: `effects-metrics-${randomUUID()}`,
      markdown: 'Counted until its author is gone.',
      createdById: author.id,
      communityId: community.id,
    })
    await insertTestCommunityPostReview({ communityId: community.id, postId })
    const postCount = async () => (await getCommunityMetricsCached(community.id))!.post_count
    expect(await postCount()).toBe(1)
    // A fill writes to Valkey without being awaited, so wait for the first hit.
    await vi.waitFor(async () => {
      expect(await captureScopedTestQueries(postCount)).toEqual([])
    })
    await softDeleteUser(author.id)
    expect(await captureScopedTestQueries(postCount)).toEqual([])

    const keys = [{ kind: 'impact_post' as const, uuidValue: postId }]
    await processApplyPostPublicationEffects({
      changeId: randomUUID(),
      postId,
      scope: { type: 'post', id: postId },
      reason: 'post_author_changed',
      keys,
      keyHash: hashCapturedPublicationKeys(keys),
      chunkIndex: 0,
      scopeStart: true,
      scopeTopicKeysCaptured: false,
      keyOffset: 0,
    })

    expect(await postCount()).toBe(0)
  })
})
