import { optionArgs, callStructuredMcpTool } from '@voucha/test-helpers/mcp-tool-contract'
import {
  addDummyEmbeddingToPost,
  createTestPost,
  createTestUser,
  makeNearbyEmbedding,
  makeRandomEmbedding,
  seedSearchEmbeddingCache,
} from '@voucha/test-helpers'
import {
  seedMcpPostReadabilityFixtures,
  type McpPostReadabilityFixtures,
} from '@voucha/test-helpers/mcp-post-readability-fixtures'
import type { PrivateUser } from '@services/users/types'
import { createRequest } from '@voucha/test-helpers/api/server'
import { beforeAll, describe, expect, it } from 'vitest'

type Caller = PrivateUser & { membership_plan: null }

const SCOPES = ['posts:read'] as const
const asCaller = (user: PrivateUser): Caller => ({ ...user, membership_plan: null })

// Search discovery follows GET /api/v1/posts. Direct post details have their own read policy.
describe('read_posts.search agrees with GET /api/v1/posts — real DB', () => {
  const token = `srchagree${crypto.randomUUID().replaceAll('-', '')}`
  const semanticQuery = `agreement post search ${crypto.randomUUID()}`
  const queryEmbedding = makeRandomEmbedding()
  const roles = ['author', 'administrator', 'stranger'] as const
  const modes = ['keyword', 'semantic', 'similar-post'] as const
  let callers: Record<(typeof roles)[number], Caller>
  let fixtures: McpPostReadabilityFixtures
  let searches: Record<(typeof modes)[number], Record<string, unknown>>

  const call = (caller: Caller, name: string, args: Record<string, unknown>) =>
    callStructuredMcpTool(caller, name, args, SCOPES)

  const searchIds = async (caller: Caller, args: Record<string, unknown>) => {
    const ids: string[] = []
    for (const post_type of [undefined, 'comment']) {
      const page = await call(
        caller,
        'read_posts',
        optionArgs('search', {
          ...args,
          ...(post_type && { post_type }),
          limit: 100,
        }),
      )
      ids.push(...(page['results'] as { id: string }[]).map(result => result.id))
    }
    return ids
  }

  beforeAll(async () => {
    const author = await createTestUser()
    callers = {
      author: asCaller(author),
      administrator: asCaller(await createTestUser({ administrator: true })),
      stranger: asCaller(await createTestUser()),
    }
    await seedSearchEmbeddingCache(semanticQuery, queryEmbedding)
    fixtures = await seedMcpPostReadabilityFixtures(author, { token, embedding: queryEmbedding })
    const seed = await createTestPost({ user: author, title: `${token} similar seed` })
    await addDummyEmbeddingToPost(seed.id, { embedding: makeNearbyEmbedding(queryEmbedding) })
    searches = {
      keyword: { text_search_query: token },
      semantic: { semantic_search_query: semanticQuery },
      'similar-post': { similar_post_id: seed.id },
    }
  })

  describe.each(roles)('%s', role => {
    it.each(modes)('matches REST discovery for %s search', async mode => {
      const caller = callers[role]
      const args = searches[mode]
      const mcpIds = await searchIds(caller, args)
      const request = createRequest()
      await request.authenticateAs(caller)
      const restIds: string[] = []
      const { similar_post_id, ...restArgs } = args
      for (const post_type of [undefined, 'comment']) {
        const response = await request
          .get('/api/v1/posts')
          .query({
            ...restArgs,
            ...(typeof similar_post_id === 'string' && { similar_post: similar_post_id }),
            ...(post_type && { post_types: post_type }),
            limit: 100,
          })
          .expect(200)
        restIds.push(...(response.body.results as { id: string }[]).map(result => result.id))
      }
      expect(mcpIds.toSorted()).toEqual(restIds.toSorted())
      expect(mcpIds).toContain(fixtures.readable[0]!.id)
    })
  })

  it('keeps follower-only private posts out for an unrelated viewer', async () => {
    const followersOnly = fixtures.hidden.find(post => post.label === 'followers-only post')!
    const mutualOnly = fixtures.hidden.find(post => post.label === 'mutual-followers-only post')!
    const strangerIds = await searchIds(callers.stranger, { text_search_query: token })
    expect(strangerIds).not.toContain(followersOnly.id)
    expect(strangerIds).not.toContain(mutualOnly.id)
    for (const caller of [callers.author, callers.administrator]) {
      const ids = await searchIds(caller, { text_search_query: token })
      expect(ids).toEqual(expect.arrayContaining([followersOnly.id, mutualOnly.id]))
    }
  })
})
