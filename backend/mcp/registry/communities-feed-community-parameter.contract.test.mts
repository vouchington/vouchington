import { describe, expect, it } from 'vitest'
import {
  createTestPost,
  createTestUser,
  insertTestCommunity,
  insertTestCommunityMember,
  insertTestCommunityPostReview,
} from '@voucha/test-helpers'
import { createRequest } from '@voucha/test-helpers/api/server'
import {
  clearCapturedQueries,
  disableQueryCapture,
  enableQueryCapture,
  extractQueryName,
  getCapturedQueries,
} from '@voucha/test-helpers/explain-analyze'
import { callStructuredMcpTool, optionArgs } from '@voucha/test-helpers/mcp-tool-contract'

async function countCommunityLookups(run: () => Promise<void>): Promise<number> {
  clearCapturedQueries()
  enableQueryCapture()
  try {
    await run()
    return getCapturedQueries().filter(
      query => extractQueryName(query.text) === 'getCommunitiesByAnySlugs',
    ).length
  } finally {
    disableQueryCapture()
    clearCapturedQueries()
  }
}

describe('community parameter on the Communities feed', () => {
  it('is ignored without a lookup on REST and MCP', async () => {
    const viewer = await createTestUser()
    const author = await createTestUser()
    const [joined, other, looked] = await Promise.all([
      insertTestCommunity({ createdById: author.id, visibility: 'public' }),
      insertTestCommunity({ createdById: author.id, visibility: 'public' }),
      insertTestCommunity({ createdById: author.id, visibility: 'public' }),
    ])
    await insertTestCommunityMember({ communityId: joined.id, userId: viewer.id })
    const post = await createTestPost({ user: author, community_id: joined.id })
    await insertTestCommunityPostReview({
      communityId: joined.id,
      postId: post.id,
      submittedById: author.id,
    })
    const request = createRequest()
    await request.authenticateAs(viewer)

    const restLookups = await countCommunityLookups(async () => {
      const { body } = await request
        .get('/api/v1/feeds/posts/follow_communities')
        .query({ community: other.slug })
        .expect(200)
      expect(body.results.map((row: { entity_id: string }) => row.entity_id)).toEqual([post.id])
    })
    const mcpLookups = await countCommunityLookups(async () => {
      const page = await callStructuredMcpTool(
        { ...viewer, membership_plan: null },
        'read_feed',
        optionArgs('posts', { feed_type: 'follow_communities', community: other.slug }),
        ['feeds:read'],
      )
      expect(page).toMatchObject({ success: true, results: [{ entity_id: post.id }] })
    })

    // Following does look the community up, so the capture can see that query.
    const followingLookups = await countCommunityLookups(async () => {
      await request.get('/api/v1/feeds/posts/any').query({ community: looked.slug }).expect(200)
    })

    expect({ restLookups, mcpLookups }).toEqual({ restLookups: 0, mcpLookups: 0 })
    expect(followingLookups).toBeGreaterThan(0)
  })
})
