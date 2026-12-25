import { it, expect, beforeAll, describe } from 'vitest'
import { searchPostModerationsByPostIds } from '../search-post-moderations.mts'
import { createPost } from '@services/posts'
import {
  createTestAgent,
  createTestUser,
  insertTestAgentModeration,
  insertTestAgentPrompt,
  WEB_PROVENANCE,
} from '@voucha/test-helpers'
import type { PrivateUser } from '@services/users/types'

describe('search-post-moderations', () => {
  let user: PrivateUser
  let agentId: string
  let promptId: string
  let moderatorSlug: string

  function randomSuffix(): string {
    return Math.random().toString(36).slice(2, 10)
  }

  beforeAll(async () => {
    user = await createTestUser()

    const random = randomSuffix()
    moderatorSlug = `test-mod-${random}`
    const moderator = await createTestAgent({ slug: moderatorSlug, activated: true })
    agentId = moderator.id

    promptId = await insertTestAgentPrompt({ agentId })
  })
  it('searchPostModerationsByPostIds - returns empty array for empty input', async () => {
    const results = await searchPostModerationsByPostIds([])
    expect(results).toEqual([])
  })

  it('searchPostModerationsByPostIds - returns empty array when no moderations exist', async () => {
    const random = randomSuffix()
    const post = await createPost(user, WEB_PROVENANCE, {
      title: `Test Post ${random}`,
      markdown: `Content ${random}`,
      post_type: 'discussion',
    })
    const results = await searchPostModerationsByPostIds([post.id])
    expect(results).toEqual([])
  })

  it('searchPostModerationsByPostIds - returns moderation with correct fields', async () => {
    const random = randomSuffix()
    const post = await createPost(user, WEB_PROVENANCE, {
      title: `Test Post ${random}`,
      markdown: `Content ${random}`,
      post_type: 'discussion',
    })
    await insertTestAgentModeration({
      postId: post.id,
      promptId,
      agentId,
      flagged: true,
      results: { flagged: true, confidence_score: 0.87, confidence_threshold: 0.8 },
    })

    const results = await searchPostModerationsByPostIds([post.id])
    expect(results).toHaveLength(1)
    expect(results[0].post_id).toBe(post.id)
    expect(results[0].agent_id).toBe(agentId)
    expect(results[0].prompt_id).toBe(promptId)
    expect(results[0].id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i)
    expect(results[0].is_flagged).toBe(true)
    expect(results[0].results).toEqual({
      flagged: true,
      confidence_score: 0.87,
      confidence_threshold: 0.8,
    })
    expect(results[0].moderator_slug).toBe(moderatorSlug)
    expect(typeof results[0].input_sha256).toBe('string')
    expect(results[0].input_sha256).toHaveLength(64) // 32 bytes as hex
  })

  it('searchPostModerationsByPostIds - returns moderations for multiple posts', async () => {
    const random = randomSuffix()
    const post1 = await createPost(user, WEB_PROVENANCE, {
      title: `Post 1 ${random}`,
      markdown: `Content 1 ${random}`,
      post_type: 'discussion',
    })
    const post2 = await createPost(user, WEB_PROVENANCE, {
      title: `Post 2 ${random}`,
      markdown: `Content 2 ${random}`,
      post_type: 'discussion',
    })
    await insertTestAgentModeration({ postId: post1.id, promptId, agentId, flagged: false })
    await insertTestAgentModeration({ postId: post2.id, promptId, agentId, flagged: true })

    const results = await searchPostModerationsByPostIds([post1.id, post2.id])
    const postIds = results.map(r => r.post_id)
    expect(postIds).toContain(post1.id)
    expect(postIds).toContain(post2.id)
  })

  it('searchPostModerationsByPostIds - caps results at 10 per post', async () => {
    const random = randomSuffix()
    const post = await createPost(user, WEB_PROVENANCE, {
      title: `Test Post ${random}`,
      markdown: `Content ${random}`,
      post_type: 'discussion',
    })
    const insertedIds: string[] = []
    for (let i = 0; i < 12; i++) {
      insertedIds.push(await insertTestAgentModeration({ postId: post.id, promptId, agentId }))
    }

    await insertTestAgentModeration({ postId: post.id, promptId, agentId, deletedAt: new Date() })
    const results = await searchPostModerationsByPostIds([post.id, post.id])
    expect(results.map(row => row.id)).toEqual(insertedIds.toSorted().toReversed().slice(0, 10))
  })

  it('searchPostModerationsByPostIds - keeps the latest ten per post with slugs only for moderators', async () => {
    const random = randomSuffix()
    const [postA, postB] = await Promise.all(
      [0, 1].map(index =>
        createPost(user, WEB_PROVENANCE, {
          title: `Slug Post ${index} ${random}`,
          markdown: `Content ${index} ${random}`,
          post_type: 'discussion',
        }),
      ),
    )
    const tagger = await createTestAgent({ agentType: 'autotagger' })
    const taggerPromptId = await insertTestAgentPrompt({ agentId: tagger.id })
    const expected: Array<{ id: string; post_id: string; agent_id: string; slug: string | null }> =
      []
    for (const post of [postA, postB]) {
      const ids: string[] = []
      for (let i = 0; i < 12; i++) {
        const byModerator = i % 2 === 0
        const id = await insertTestAgentModeration({
          postId: post.id,
          promptId: byModerator ? promptId : taggerPromptId,
          agentId: byModerator ? agentId : tagger.id,
        })
        ids.push(id)
      }
      for (const id of ids.toSorted().toReversed().slice(0, 10)) {
        const byModerator = ids.indexOf(id) % 2 === 0
        expected.push({
          id,
          post_id: post.id,
          agent_id: byModerator ? agentId : tagger.id,
          slug: byModerator ? moderatorSlug : null,
        })
      }
    }
    expected.sort((a, b) => (a.post_id === b.post_id ? 0 : a.post_id < b.post_id ? -1 : 1))

    const results = await searchPostModerationsByPostIds([postB.id, postA.id])
    expect(
      results.map(row => ({
        id: row.id,
        post_id: row.post_id,
        agent_id: row.agent_id,
        slug: row.moderator_slug,
      })),
    ).toEqual(expected)
  })
  it('searchPostModerationsByPostIds - reports an Approve match as passed', async () => {
    const random = randomSuffix()
    const post = await createPost(user, WEB_PROVENANCE, {
      title: `Test Post ${random}`,
      markdown: `Content ${random}`,
      post_type: 'discussion',
    })
    const ids: Record<string, string> = {}
    for (const ruleQuestion of ['fits', 'breaks'] as const) {
      ids[ruleQuestion] = await insertTestAgentModeration({
        postId: post.id,
        // One result per post, content and prompt, so each question needs its own prompt.
        promptId: await insertTestAgentPrompt({ agentId }),
        agentId,
        flagged: true,
        results: { flagged: true },
        ruleQuestion,
      })
    }

    const results = await searchPostModerationsByPostIds([post.id])

    expect(Object.fromEntries(results.map(row => [row.id, row.is_flagged]))).toEqual({
      [ids['fits']!]: false,
      [ids['breaks']!]: true,
    })
  })
})
