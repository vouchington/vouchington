import { describe, expect, it } from 'vitest'
import {
  createRandomString,
  createTestUser,
  insertTestAgentModeration,
  insertTestCommunity,
  insertTestCommunityAgentPrompt,
  insertTestCommunityPostReview,
  insertTestPost,
  setPostOpenAIModerationFlaggedOnly,
  setTestCommunityPostReviewAutomodFlag,
  updateTestCommunityPostReviewState,
} from '@voucha/test-helpers'
import { searchRecentAutomodActions } from './recent-actions.mts'

describe('recent automod action cursors', () => {
  it('splits tied confidence and action timestamps by source key', async () => {
    const owner = await createTestUser()
    const random = createRandomString(8)
    const community = await insertTestCommunity({
      createdById: owner.id,
      slug: `training-tied-cursor-${random}`,
    })
    const prompt = await insertTestCommunityAgentPrompt({
      communityId: community.id,
      createdById: owner.id,
      slotAllocated: true,
    })

    const tiedAt = new Date()
    const tiedKeys = await Promise.all(
      [1, 2].map(async idx => {
        const postId = await insertTestPost({
          title: `Tied ${idx} ${random}`,
          slug: `tied-${idx}-${random}`,
          createdById: owner.id,
          markdown: `Tied ${idx} ${random}.`,
          postType: 'discussion',
        })
        await insertTestCommunityPostReview({
          communityId: community.id,
          postId,
          submittedById: owner.id,
        })
        await updateTestCommunityPostReviewState({
          communityId: community.id,
          postId,
          unpublishedAt: tiedAt,
        })
        await setTestCommunityPostReviewAutomodFlag({
          postId,
          action: 'unpublish',
          flaggedAt: tiedAt,
        })
        const modId = await insertTestAgentModeration({
          postId,
          agentId: prompt.agent_id,
          promptId: prompt.id,
          flagged: true,
          results: { flagged: true, confidence_score: 0.4 },
        })
        return `community_prompt:${modId}`
      }),
    )
    const [firstKey, secondKey] = tiedKeys.toSorted((a, b) => b.localeCompare(a))

    const first = await searchRecentAutomodActions(community.id, { limit: 1 })
    expect(first.actions.map(action => action.source_key)).toEqual([firstKey])
    expect(first.hasNextPage).toBe(true)
    expect(first.endCursor).toBeTruthy()

    const second = await searchRecentAutomodActions(community.id, {
      limit: 1,
      after: first.endCursor!,
    })
    expect(second.actions.map(action => action.source_key)).toEqual([secondKey])
    expect(second.hasNextPage).toBe(false)
    expect(second.endCursor).toBeNull()
  })

  it('continues inside the null-confidence group', async () => {
    const owner = await createTestUser()
    const random = createRandomString(8)
    const community = await insertTestCommunity({
      createdById: owner.id,
      slug: `training-null-cursor-${random}`,
    })
    const nullPostIds = await Promise.all(
      [1, 2, 3].map(async idx => {
        const postId = await insertTestPost({
          title: `Null conf ${idx} ${random}`,
          slug: `null-conf-${idx}-${random}`,
          createdById: owner.id,
          markdown: `Null conf ${idx} ${random}.`,
          communityId: community.id,
          postType: 'discussion',
          clearanceStatus: 'rejected',
        })
        await setPostOpenAIModerationFlaggedOnly(postId, true)
        return postId
      }),
    )

    const full = await searchRecentAutomodActions(community.id, { limit: 10 })
    expect(full.actions).toHaveLength(3)
    expect(full.actions.map(action => action.confidence_score)).toEqual([null, null, null])
    expect(new Set(full.actions.map(action => action.post_id))).toEqual(new Set(nullPostIds))

    const expectedKeys = full.actions.map(action => action.source_key)
    const first = await searchRecentAutomodActions(community.id, { limit: 1 })
    expect(first.actions.map(action => action.source_key)).toEqual(expectedKeys.slice(0, 1))
    expect(first.hasNextPage).toBe(true)
    expect(first.endCursor).toBeTruthy()

    const second = await searchRecentAutomodActions(community.id, {
      limit: 1,
      after: first.endCursor!,
    })
    expect(second.actions.map(action => action.source_key)).toEqual(expectedKeys.slice(1, 2))
    expect(second.hasNextPage).toBe(true)
    expect(second.endCursor).toBeTruthy()

    const last = await searchRecentAutomodActions(community.id, {
      limit: 1,
      after: second.endCursor!,
    })
    expect(last.actions.map(action => action.source_key)).toEqual(expectedKeys.slice(2))
    expect(last.hasNextPage).toBe(false)
    expect(last.endCursor).toBeNull()
  })
})
