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
  setPostSpamDetectionResults,
  setTestCommunityPostReviewAutomodFlag,
  updateTestCommunityPostReviewState,
} from '@voucha/test-helpers'
import { recordModerationTrainingFeedback } from './feedback.mts'
import { searchRecentAutomodActions } from './recent-actions.mts'

describe('recent automod actions pagination and community_prompt coverage', () => {
  it('paginates across two pages with a continuation cursor and resolves post_href after LIMIT', async () => {
    const owner = await createTestUser()
    const random = createRandomString(8)
    const community = await insertTestCommunity({
      createdById: owner.id,
      slug: `training-two-page-${random}`,
    })
    const blogRootId = await insertTestPost({
      title: `Blog root ${random}`,
      slug: `blog-root-${random}`,
      createdById: owner.id,
      markdown: `Blog root ${random}.`,
      communityId: community.id,
      postType: 'blog_post',
    })
    const storyRootId = await insertTestPost({
      title: `Data point root ${random}`,
      slug: `data-point-root-${random}`,
      createdById: owner.id,
      markdown: `Data point root ${random}.`,
      communityId: community.id,
      postType: 'data_point',
    })
    const firstCommentId = await insertTestPost({
      title: '',
      slug: `page1-comment-${random}`,
      createdById: owner.id,
      markdown: `First low-confidence comment ${random}.`,
      communityId: community.id,
      postType: 'comment',
      rootId: blogRootId,
      parentId: blogRootId,
      clearanceStatus: 'rejected',
    })
    await setPostSpamDetectionResults(firstCommentId, [
      { signal: 'spam', score: 0.2, flagged: true },
    ])

    const secondPostId = await insertTestPost({
      title: `Mid-confidence post ${random}`,
      slug: `page1-post-${random}`,
      createdById: owner.id,
      markdown: `Mid-confidence post ${random}.`,
      communityId: community.id,
      postType: 'discussion',
      clearanceStatus: 'rejected',
    })
    await setPostSpamDetectionResults(secondPostId, [{ signal: 'spam', score: 0.6, flagged: true }])

    const thirdCommentId = await insertTestPost({
      title: '',
      slug: `page2-comment-${random}`,
      createdById: owner.id,
      markdown: `Null-confidence clearance comment ${random}.`,
      communityId: community.id,
      postType: 'comment',
      rootId: storyRootId,
      parentId: storyRootId,
      clearanceStatus: 'rejected',
    })
    await setPostOpenAIModerationFlaggedOnly(thirdCommentId, true)

    const page1 = await searchRecentAutomodActions(community.id, { limit: 2 })
    expect(page1.hasNextPage).toBe(true)
    expect(page1.endCursor).toBeTruthy()
    expect(page1.actions.map(action => action.post_id)).toEqual([firstCommentId, secondPostId])
    expect(page1.actions[0]?.post_href).toBe(`/blog-post/${blogRootId}/comment/${firstCommentId}`)
    expect(page1.actions[1]?.post_href).toBe(`/discussion/${secondPostId}`)

    const page2 = await searchRecentAutomodActions(community.id, {
      limit: 2,
      after: page1.endCursor!,
    })
    expect(page2.hasNextPage).toBe(false)
    expect(page2.endCursor).toBeNull()
    expect(page2.actions.map(action => action.post_id)).toEqual([thirdCommentId])
    expect(page2.actions[0]?.post_href).toBe(`/data-point/${storyRootId}/comment/${thirdCommentId}`)
    expect(page2.stats).toEqual({
      total_count: 3,
      false_positive_count: 0,
      false_positive_rate: 0,
    })
  })

  it('resolves latest feedback and unreviewed pages for community_prompt actions', async () => {
    const owner = await createTestUser()
    const random = createRandomString(8)
    const community = await insertTestCommunity({
      createdById: owner.id,
      slug: `training-prompt-latest-${random}`,
    })
    const prompt = await insertTestCommunityAgentPrompt({
      communityId: community.id,
      createdById: owner.id,
      slotAllocated: true,
    })

    const reviewedPostId = await insertTestPost({
      title: `Prompt reviewed ${random}`,
      slug: `prompt-reviewed-${random}`,
      createdById: owner.id,
      markdown: `Prompt reviewed ${random}.`,
      postType: 'discussion',
    })
    const flaggedAt = new Date()
    await insertTestCommunityPostReview({
      communityId: community.id,
      postId: reviewedPostId,
      submittedById: owner.id,
    })
    await updateTestCommunityPostReviewState({
      communityId: community.id,
      postId: reviewedPostId,
      unpublishedAt: flaggedAt,
    })
    await setTestCommunityPostReviewAutomodFlag({
      postId: reviewedPostId,
      action: 'unpublish',
      flaggedAt,
    })
    const reviewedModerationId = await insertTestAgentModeration({
      postId: reviewedPostId,
      agentId: prompt.agent_id,
      promptId: prompt.id,
      flagged: true,
      results: { flagged: true, confidence_score: 0.35 },
    })

    const unreviewedPostId = await insertTestPost({
      title: `Prompt unreviewed ${random}`,
      slug: `prompt-unreviewed-${random}`,
      createdById: owner.id,
      markdown: `Prompt unreviewed ${random}.`,
      postType: 'discussion',
    })
    await insertTestCommunityPostReview({
      communityId: community.id,
      postId: unreviewedPostId,
      submittedById: owner.id,
    })
    await updateTestCommunityPostReviewState({
      communityId: community.id,
      postId: unreviewedPostId,
      unpublishedAt: flaggedAt,
    })
    await setTestCommunityPostReviewAutomodFlag({
      postId: unreviewedPostId,
      action: 'unpublish',
      flaggedAt,
    })
    await insertTestAgentModeration({
      postId: unreviewedPostId,
      agentId: prompt.agent_id,
      promptId: prompt.id,
      flagged: true,
      results: { flagged: true, confidence_score: 0.45 },
    })

    // Older true_positive superseded by newer false_positive -> latest wins in stats and excludes from paged.
    await recordModerationTrainingFeedback({
      trainingEvidence: 'staff_or_user',
      sourceType: 'community_prompt',
      eventType: 'automod_reviewed',
      label: 'true_positive',
      humanAction: 'keep_removed',
      actorUserId: owner.id,
      communityId: community.id,
      postId: reviewedPostId,
      agentModerationId: reviewedModerationId,
    })
    await recordModerationTrainingFeedback({
      trainingEvidence: 'staff_or_user',
      sourceType: 'community_prompt',
      eventType: 'automod_reviewed',
      label: 'false_positive',
      humanAction: 'label_only',
      actorUserId: owner.id,
      communityId: community.id,
      postId: reviewedPostId,
      agentModerationId: reviewedModerationId,
    })

    const result = await searchRecentAutomodActions(community.id, {
      sourceType: 'community_prompt',
      limit: 10,
    })
    expect(result.actions.map(action => action.post_id)).toEqual([unreviewedPostId])
    expect(result.actions[0]?.source_type).toBe('community_prompt')
    expect(result.stats).toEqual({
      total_count: 2,
      false_positive_count: 1,
      false_positive_rate: 0.5,
    })
  })

  it('splits same-confidence same-action_at ties and continues inside null-confidence cursors', async () => {
    const owner = await createTestUser()
    const random = createRandomString(8)
    const community = await insertTestCommunity({
      createdById: owner.id,
      slug: `training-tie-null-cursor-${random}`,
    })
    const prompt = await insertTestCommunityAgentPrompt({
      communityId: community.id,
      createdById: owner.id,
      slotAllocated: true,
    })

    // Two community_prompt actions sharing identical confidence_score and action_at (tie-broken by source_key DESC).
    const tiedAt = new Date()
    const tiedPosts = await Promise.all(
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
        return { postId, sourceKey: `community_prompt:${modId}` }
      }),
    )
    const expectedTiedKeys = tiedPosts.map(p => p.sourceKey).toSorted((a, b) => b.localeCompare(a))

    // Three null-confidence openai_omni actions so a null-confidence cursor continues inside the null group.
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
    expect(full.actions).toHaveLength(5)
    expect(full.actions.slice(0, 2).map(a => a.source_key)).toEqual(expectedTiedKeys)
    expect(full.actions.slice(2).every(a => a.confidence_score === null)).toBe(true)
    expect(new Set(full.actions.slice(2).map(a => a.post_id))).toEqual(new Set(nullPostIds))

    // Walk page-by-page (limit=1): splits tied non-null pair (p1 -> p2) and walks inside null group (p3 -> p4 -> p5).
    const walkedKeys: string[] = []
    let cursor: string | undefined
    for (let pageIndex = 0; pageIndex < 5; pageIndex += 1) {
      const page = await searchRecentAutomodActions(community.id, { limit: 1, after: cursor })
      expect(page.actions).toHaveLength(1)
      walkedKeys.push(page.actions[0]!.source_key)
      expect(page.hasNextPage).toBe(pageIndex < 4)
      cursor = page.endCursor ?? undefined
    }
    expect(walkedKeys).toEqual(full.actions.map(a => a.source_key))
  })
})
