import { describe, it, expect } from 'vitest'

import { createRequest } from '@voucha/test-helpers/api/server'
import {
  createRandomString,
  createTestUser,
  softDeleteUser,
  insertTestCommunity,
  insertTestCommunityMember,
  insertTestPendingCommunityPostReview,
} from '@voucha/test-helpers'
import { insertTestPost } from '@voucha/test-helpers/entities/posts'
import { createTestPlusMcpCaller } from '@voucha/test-helpers/mcp-plus-caller'
import { callStructuredMcpTool, optionArgs } from '@voucha/test-helpers/mcp-tool-contract'
import { insertTestModerationQueueClaim } from '@voucha/test-helpers/entities/moderation-queue-claims'
import { useFeatureFlags } from '@voucha/test-helpers/feature-flags'
import { addUrl } from '@services/urls/upsert'

describe('GET /api/v1/communities/:slug/posts/pending post_link_embeds sidecar', () => {
  useFeatureFlags('moderationQueueClaims')

  it('returns the embed and claim for a pending link after its author is deleted', async () => {
    const user = await createTestPlusMcpCaller()
    const author = await createTestUser()
    const random = createRandomString(8)
    const community = await insertTestCommunity({
      createdById: user.id,
      slug: `pending-link-embed-${random}`,
      post_approval_required_at: new Date(),
    })
    await insertTestCommunityMember({ communityId: community.id, userId: user.id, role: 'owner' })

    const href = `https://example-pending-${random}.com/article`
    const url = await addUrl(null, href, { content_type: 'text/html', skipCreatedEvents: true })
    const urlId = url!.id

    const postId = await insertTestPost({
      title: `Pending Link Post ${random}`,
      slug: `pending-link-post-${random}`,
      createdById: author.id,
      markdown: '',
      postType: 'link',
      urlId,
      communityId: community.id,
    })

    await insertTestPendingCommunityPostReview({
      communityId: community.id,
      postId,
      submittedById: author.id,
    })
    await insertTestModerationQueueClaim({
      communityId: community.id,
      postId,
      claimedById: user.id,
    })

    await softDeleteUser(author.id)
    const request = createRequest()
    await request.authenticateAs(user)

    const response = await request
      .get(`/api/v1/communities/${community.slug}/posts/pending`)
      .expect(200)

    const resultIds = response.body.results.map((r: { id: string }) => r.id)
    expect(resultIds).toContain(postId)
    expect(response.body.post_link_embeds).toBeDefined()
    expect(response.body.post_link_embeds[postId].source_url).toBe(href)
    expect(response.body.posts[postId].created_by).toBeNull()
    expect(response.body.posts[postId].claim.claimed_by_id).toBe(user.id)

    const page = await callStructuredMcpTool(
      user,
      'read_community_moderation',
      optionArgs('list_pending_posts', { community: community.id }),
      ['community-moderation:read'],
    )
    expect(page).toMatchObject({
      posts: { [postId]: { created_by: null, claim: { claimed_by_id: user.id } } },
      post_link_embeds: { [postId]: { source_url: href } },
    })
  })
})
