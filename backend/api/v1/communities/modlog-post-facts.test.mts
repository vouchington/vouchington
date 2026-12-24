import { describe, expect, it } from 'vitest'
import { unpublishPost } from '@services/communities/publications/moderate'
import { removeCommentAsAgent } from '@services/posts/agent-moderate'
import {
  deleteCommunityAgentPrompt,
  updateCommunityAgentPrompt,
} from '@services/community-agent-prompts'
import { setPostClearanceStatus } from '@services/post-clearance'
import {
  archiveTestCommunity,
  createTestUser,
  deleteTestPost,
  insertTestPost,
  recordTestPostModerationDisposition,
  updateTestCommunityPostReviewState,
} from '@voucha/test-helpers'
import { createRequest } from '@voucha/test-helpers/api/server'
import {
  createPublishedPost,
  removeByRule,
  removeWaitingByRule,
  flagByAgent,
  removeByAgent,
  readModlog,
  reinstate,
  recordRemoval,
  openAiKey,
} from '@voucha/test-helpers/api/v1/communities/modlog-history-test-support'

describe('GET modlog post facts', () => {
  it('names a rule removal and its rule, and offers the reinstatement the endpoint applies', async () => {
    const post = await createPublishedPost()
    const { sourceKey } = await removeByRule(post)

    const before = await readModlog(post)
    expect(before.posts[post.postId]).toMatchObject({
      title_state: 'shown',
      title: post.title,
      can_open: true,
      slug: post.slug,
      reinstate_source_key: sourceKey,
    })
    expect(Object.values(before.automod_rules)).toEqual([{ rule_text: 'No adverts.' }])

    const response = await reinstate(post, sourceKey)
    expect(response.body).toMatchObject({ applied_action: true })
    const after = await readModlog(post)
    expect(after.posts[post.postId]).toMatchObject({
      can_open: true,
      slug: post.slug,
      reinstate_source_key: null,
    })
  })

  it('does not present reworded rule text as the text that acted', async () => {
    const post = await createPublishedPost()
    const { rule } = await removeByRule(post)
    await updateCommunityAgentPrompt(
      post.owner,
      { id: rule.id, community_id: post.community.id },
      { prompt: 'No jokes.' },
    )

    const body = await readModlog(post)
    expect(Object.values(body.automod_rules)).toEqual([{ rule_text: 'No adverts.' }])
    expect(JSON.stringify(body.automod_rules)).not.toContain('No jokes.')
  })

  it('names the wording that acted after the rule is deleted', async () => {
    const post = await createPublishedPost()
    const { rule } = await removeByRule(post)
    await deleteCommunityAgentPrompt(post.owner, rule)

    const body = await readModlog(post)
    expect(Object.values(body.automod_rules)).toEqual([{ rule_text: 'No adverts.' }])
  })

  it('offers nothing for a removal a moderator made', async () => {
    const post = await createPublishedPost()
    await unpublishPost(post.owner, post.community.id, post.postId)

    const body = await readModlog(post)
    expect(body.posts[post.postId]).toMatchObject({
      title: post.title,
      can_open: true,
      reinstate_source_key: null,
    })
    expect(body.automod_rules).toEqual({})
  })

  it('offers each platform agent flag in turn until the last one lifts the rejection', async () => {
    const post = await createPublishedPost()
    await flagByAgent(post)
    await removeByAgent(post)

    for (const applied of [false, true]) {
      const key = (await readModlog(post)).posts[post.postId]!.reinstate_source_key as string
      expect(key).toMatch(/^agent_moderation:/)
      expect((await reinstate(post, key)).body).toMatchObject({ applied_action: applied })
    }
    expect((await readModlog(post)).posts[post.postId]).toMatchObject({
      reinstate_source_key: null,
    })
  })

  // Moderation history offers only agent and rule reinstatements. Automod review takes the
  // classifier key.
  it('offers nothing while a platform classifier flag holds the post', async () => {
    const post = await createPublishedPost()
    const sourceKey = await removeByAgent(post)
    await recordTestPostModerationDisposition({
      postId: post.postId,
      source: 'openai_omni',
      disposition: 'review',
      reasonCode: 'provider_flagged',
    })

    expect((await readModlog(post)).posts[post.postId]).toMatchObject({
      title: post.title,
      reinstate_source_key: null,
    })
    expect((await reinstate(post, sourceKey)).body).toMatchObject({ applied_action: false })
    // Both flags are then labelled false positives, so nothing else holds the post.
    expect((await reinstate(post, openAiKey(post))).body).toMatchObject({ applied_action: true })
  })

  it('offers nothing when a rule and a platform check both withdrew the post', async () => {
    const post = await createPublishedPost()
    const { sourceKey } = await removeByRule(post)
    await flagByAgent(post)
    await setPostClearanceStatus(post.postId, 'rejected')

    expect((await readModlog(post)).posts[post.postId]).toMatchObject({
      reinstate_source_key: null,
    })
    expect((await reinstate(post, sourceKey)).body).toMatchObject({ applied_action: false })
  })

  it('offers nothing once the removal has been kept', async () => {
    const post = await createPublishedPost()
    const { sourceKey } = await removeByRule(post)
    const request = createRequest()
    await request.authenticateAs(post.owner)
    await request
      .post(`/api/v1/communities/${post.community.slug}/automod/recent-actions/feedback`)
      .send({ source_key: sourceKey, outcome: 'true_positive', action: 'keep_removed' })
      .expect(201)

    expect((await readModlog(post)).posts[post.postId]).toMatchObject({
      reinstate_source_key: null,
    })
    expect((await reinstate(post, sourceKey)).status).toBe(409)
  })

  it('offers nothing to a viewer the endpoint refuses', async () => {
    const post = await createPublishedPost()
    await removeByRule(post)
    const staffModerator = await createTestUser({ extraRoles: ['moderator'] })

    expect((await readModlog(post, staffModerator)).posts[post.postId]).toMatchObject({
      reinstate_source_key: null,
    })
  })

  it('offers nothing in an archived community', async () => {
    const post = await createPublishedPost()
    const { sourceKey } = await removeByRule(post)
    expect((await readModlog(post)).posts[post.postId]).toMatchObject({
      reinstate_source_key: sourceKey,
    })

    await archiveTestCommunity({ communityId: post.community.id, archivedById: post.owner.id })

    expect((await readModlog(post)).posts[post.postId]).toMatchObject({
      reinstate_source_key: null,
    })
  })

  it('says a removed comment is a comment, without its text', async () => {
    const post = await createPublishedPost()
    const commentId = await insertTestPost({
      postType: 'comment',
      parentId: post.postId,
      rootId: post.postId,
      communityId: post.community.id,
      createdById: post.author.id,
      title: '',
      slug: `modlog-comment-${post.postId}`,
      markdown: 'Removed comment text.',
    })
    await expect(removeCommentAsAgent(commentId)).resolves.toBe('removed')

    const body = await readModlog(post)
    expect(body.posts[commentId]).toMatchObject({
      post_type: 'comment',
      title_state: 'deleted',
      title: null,
      reinstate_source_key: null,
    })
    expect(JSON.stringify(body.posts)).not.toContain('Removed comment text.')
  })

  it('shows a deleted post as deleted, without its text', async () => {
    const post = await createPublishedPost()
    await recordRemoval(post)
    await deleteTestPost(post.postId)

    const body = await readModlog(post)
    expect(body.posts[post.postId]).toMatchObject({
      title_state: 'deleted',
      title: null,
      slug: null,
      reinstate_source_key: null,
    })
    expect(JSON.stringify(body.posts)).not.toContain(post.slug)
  })
})

type PublishedPost = Awaited<ReturnType<typeof createPublishedPost>>

const waitForApproval = (post: PublishedPost) =>
  updateTestCommunityPostReviewState({
    communityId: post.community.id,
    postId: post.postId,
    approvedAt: null,
  })

describe('reinstating from moderation history', () => {
  it.each([
    ['a public post a rule removed', (post: PublishedPost) => removeByRule(post), false, 'approve'],
    [
      'a waiting post a rule removed',
      async (post: PublishedPost) => {
        await waitForApproval(post)
        return removeWaitingByRule(post)
      },
      true,
      'hold',
    ],
    [
      'a public post a platform agent rejected',
      async (post: PublishedPost) => ({ sourceKey: await removeByAgent(post) }),
      false,
      'approve',
    ],
    [
      'a waiting post a platform agent rejected',
      async (post: PublishedPost) => {
        await waitForApproval(post)
        return { sourceKey: await removeByAgent(post) }
      },
      true,
      'hold',
    ],
  ] as const)(
    'says where %s went, in the response and the history',
    async (_name, withdraw, returnedToQueue, actionType) => {
      const post = await createPublishedPost()
      const { sourceKey } = await withdraw(post)

      expect((await reinstate(post, sourceKey)).body).toMatchObject({
        applied_action: true,
        returned_to_queue: returnedToQueue,
      })
      const entries = Object.values((await readModlog(post)).moderator_actions).filter(
        entry => entry.metadata.source_key === sourceKey,
      )
      expect(entries.map(entry => entry.action_type)).toEqual([actionType])
      expect(entries[0]!.metadata.returned_to_queue ?? false).toBe(returnedToQueue)
    },
  )
})
