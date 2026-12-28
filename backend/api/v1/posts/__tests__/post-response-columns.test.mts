import { beforeAll, describe, expect, it } from 'vitest'
import { createRequest } from '@voucha/test-helpers/api/server'
import {
  followUser,
  insertTestCommunity,
  insertTestCommunityMember,
  insertTestPost,
} from '@voucha/test-helpers'
import { insertTestPendingCommunityPostReview } from '@voucha/test-helpers/entities/community-post-reviews'
import { recordLocalTestPostOpenAIModerationDisposition } from '@voucha/test-helpers/data-stores/psql/posts'
import { createTestPlusMcpCaller } from '@voucha/test-helpers/mcp-plus-caller'
import { callStructuredMcpTool, optionArgs } from '@voucha/test-helpers/mcp-tool-contract'
import { getPublicRssPostSnapshotsCached } from '@services/posts/public-rss-snapshots'

type Caller = Awaited<ReturnType<typeof createTestPlusMcpCaller>>

const INTERNAL_COLUMN = 'is_flagged_by_openai_omni_moderation'

describe('post response columns', () => {
  let author: Caller
  let viewer: Caller
  let moderator: Caller
  let staff: Caller
  let communitySlug: string
  let communityId: string
  let approvedPostId: string
  let pendingPostId: string
  let searchToken: string

  beforeAll(async () => {
    author = await createTestPlusMcpCaller()
    viewer = await createTestPlusMcpCaller()
    moderator = await createTestPlusMcpCaller()
    staff = await createTestPlusMcpCaller({ administrator: true })
    await followUser(viewer, author)

    const community = await insertTestCommunity({ createdById: moderator.id })
    communityId = community.id
    communitySlug = community.slug
    await insertTestCommunityMember({
      communityId,
      userId: moderator.id,
      role: 'owner',
    })

    searchToken = `postcol${Date.now()}${Math.random().toString(36).slice(2, 8)}`
    approvedPostId = await insertTestPost({
      title: `Approved post ${searchToken}`,
      slug: `approved-${searchToken}`,
      markdown: `Body text for ${searchToken}`,
      createdById: author.id,
      clearanceStatus: 'approved',
    })
    await recordLocalTestPostOpenAIModerationDisposition(approvedPostId, 'review')

    pendingPostId = await insertTestPost({
      title: `Pending post ${searchToken}`,
      slug: `pending-${searchToken}`,
      markdown: `Pending body text for ${searchToken}`,
      createdById: author.id,
      communityId,
      clearanceStatus: 'approved',
    })
    await recordLocalTestPostOpenAIModerationDisposition(pendingPostId, 'review')
    await insertTestPendingCommunityPostReview({
      communityId,
      postId: pendingPostId,
      submittedById: author.id,
    })
  })

  it('omits the internal moderation column from single post responses', async () => {
    const anonRes = await createRequest().get(`/api/v1/posts/${approvedPostId}`).expect(200)
    expect(anonRes.body.post).not.toHaveProperty(INTERNAL_COLUMN)

    const viewerReq = createRequest()
    await viewerReq.authenticateAs(viewer)
    const viewerRes = await viewerReq.get(`/api/v1/posts/${approvedPostId}`).expect(200)
    expect(viewerRes.body.post).not.toHaveProperty(INTERNAL_COLUMN)

    const authorReq = createRequest()
    await authorReq.authenticateAs(author)
    const authorRes = await authorReq.get(`/api/v1/posts/${approvedPostId}`).expect(200)
    expect(authorRes.body.post).not.toHaveProperty(INTERNAL_COLUMN)
  })

  it('omits the internal moderation column from post lists, feeds, and author posts', async () => {
    const authorReq = createRequest()
    await authorReq.authenticateAs(author)
    const authorListRes = await authorReq
      .get(`/api/v1/posts?creator=${author.username}&limit=10`)
      .expect(200)
    expect(authorListRes.body.posts[approvedPostId]).toBeDefined()
    expect(authorListRes.body.posts[approvedPostId]).not.toHaveProperty(INTERNAL_COLUMN)

    const viewerReq = createRequest()
    await viewerReq.authenticateAs(viewer)
    const feedRes = await viewerReq.get('/api/v1/feeds/posts/follow_users?limit=25').expect(200)
    expect(feedRes.body.posts[approvedPostId]).toBeDefined()
    expect(feedRes.body.posts[approvedPostId]).not.toHaveProperty(INTERNAL_COLUMN)

    const anonListRes = await createRequest()
      .get(`/api/v1/posts?creator=${author.username}&limit=10`)
      .expect(200)
    expect(anonListRes.body.posts[approvedPostId]).toBeDefined()
    expect(anonListRes.body.posts[approvedPostId]).not.toHaveProperty(INTERNAL_COLUMN)
  })

  it('omits the internal moderation column from search responses', async () => {
    const searchRes = await createRequest()
      .get(`/api/v1/posts?q=${searchToken}&limit=10`)
      .expect(200)
    expect(searchRes.body.posts[approvedPostId]).toBeDefined()
    expect(searchRes.body.posts[approvedPostId]).not.toHaveProperty(INTERNAL_COLUMN)

    const omniRes = await createRequest().get(`/api/v1/search?q=${searchToken}&limit=5`).expect(200)
    expect(omniRes.body.posts.length).toBeGreaterThan(0)
    for (const item of omniRes.body.posts as Array<Record<string, unknown>>) {
      expect(item).not.toHaveProperty(INTERNAL_COLUMN)
    }
  })

  it('omits the internal moderation column from public RSS snapshots', async () => {
    const snapshots = await getPublicRssPostSnapshotsCached({ postIds: [approvedPostId] })
    expect(snapshots).toHaveLength(1)
    expect(snapshots[0]).not.toHaveProperty(INTERNAL_COLUMN)
  })

  it('omits the internal moderation column from MCP post tools', async () => {
    const isApprovedPost = (item: Record<string, unknown>) => item.id === approvedPostId
    for (const caller of [viewer, author]) {
      const details = await callStructuredMcpTool(
        caller,
        'read_posts',
        optionArgs('details', { post_id: approvedPostId }),
        ['posts:read'],
      )
      expect(details.post).not.toHaveProperty(INTERNAL_COLUMN)

      const search = await callStructuredMcpTool(
        caller,
        'read_posts',
        optionArgs('search', { q: searchToken, limit: 10 }),
        ['posts:read'],
      )
      const results = search.results as Array<Record<string, unknown>>
      const match = results.find(isApprovedPost)
      expect(match).toBeDefined()
      expect(match).not.toHaveProperty(INTERNAL_COLUMN)
    }
  })

  it('includes the internal moderation column in the community moderation queue', async () => {
    for (const caller of [moderator, staff]) {
      const req = createRequest()
      await req.authenticateAs(caller)
      const restRes = await req
        .get(`/api/v1/communities/${communitySlug}/posts/pending`)
        .expect(200)
      expect(restRes.body.posts[pendingPostId]).toMatchObject({
        [INTERNAL_COLUMN]: true,
      })

      const mcpRes = await callStructuredMcpTool(
        caller,
        'read_community_moderation',
        optionArgs('list_pending_posts', { community: communityId }),
        ['community-moderation:read'],
      )
      const mcpPosts = mcpRes.posts as Record<string, Record<string, unknown>>
      expect(mcpPosts[pendingPostId]).toMatchObject({
        [INTERNAL_COLUMN]: true,
      })
    }
  })
})
