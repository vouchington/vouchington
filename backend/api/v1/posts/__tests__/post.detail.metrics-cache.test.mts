import { resetPostClearance, setPostClearanceStatus } from '@services/post-clearance'
import { removeCommentAsAgent } from '@services/posts/agent-moderate'
import { MODERATION_SYSTEM_USERNAME } from '@services/users/constants'
import { describe, expect, it } from 'vitest'
import { createRequest } from '@voucha/test-helpers/api/server'
import {
  createSystemUser,
  createTestUser,
  insertTestPost,
  updatePostModerationData,
} from '@voucha/test-helpers'
import { settleCacheFills } from '@voucha/test-helpers/settle-cache-fills'
import {
  createPublishedPost,
  DIGEST,
  flagByAgent,
  reinstate,
} from '@voucha/test-helpers/api/v1/communities/modlog-history-test-support'
import { caches } from '@services/entity-cache/caches'
import type { PostMetrics } from '@voucha/types/entities/post'

async function discussionWithReply(clearanceStatus: 'approved' | 'rejected') {
  const root = await createPublishedPost()
  const replyId = await insertTestPost({
    title: '',
    slug: `reply-${crypto.randomUUID()}`,
    createdById: root.author.id,
    markdown: 'Reply to the discussion',
    postType: 'comment',
    parentId: root.postId,
    rootId: root.postId,
    communityId: root.community.id,
    clearanceStatus,
  })
  const request = createRequest()
  const total = async () => {
    const { body } = await request.get(`/api/v1/posts/${root.postId}`).expect(200)
    return body.post_metrics.count.descendants
  }
  const warm = async (expected: number) => {
    expect(await settleCacheFills(total)).toBe(expected)
    expect(await caches.post_metrics.get(root.postId)).toMatchObject({
      count: { descendants: expected },
    })
  }
  return { reply: { ...root, postId: replyId }, total, warm }
}

describe('GET /api/v1/posts/:idOrSlug metrics cache', () => {
  it('refreshes the cached root total immediately after an agent removes a reply', async () => {
    await createSystemUser(MODERATION_SYSTEM_USERNAME)
    const { reply, total, warm } = await discussionWithReply('approved')
    await warm(1)
    expect(await removeCommentAsAgent(reply.postId)).toBe('removed')
    expect(await total()).toBe(0)
  })

  it('refreshes the cached root total immediately after platform automod reinstates a reply', async () => {
    const { reply, total, warm } = await discussionWithReply('rejected')
    await updatePostModerationData(reply.postId, DIGEST, [], false)
    const sourceKey = await flagByAgent(reply)
    await warm(0)
    expect(await reinstate(reply, sourceKey)).toMatchObject({
      status: 201,
      body: { applied_action: true },
    })
    expect(await total()).toBe(1)
  })

  it('refreshes a warm discussion total on approval and reset of an older reply', async () => {
    const request = createRequest()
    const actor = await createTestUser({ administrator: true })
    const rootId = await insertTestPost({
      title: 'Discussion with a pending reply',
      slug: `root-${crypto.randomUUID()}`,
      createdById: actor.id,
      markdown: 'Discussion',
      postType: 'discussion',
    })
    const replyId = await insertTestPost({
      title: '',
      slug: `reply-${crypto.randomUUID()}`,
      createdById: actor.id,
      markdown: 'Awaiting approval',
      postType: 'comment',
      parentId: rootId,
      rootId,
      clearanceStatus: 'pending',
    })
    expect(
      (await request.get(`/api/v1/posts/${rootId}`).expect(200)).body.post_metrics.count
        .descendants,
    ).toBe(0)
    await setPostClearanceStatus(replyId, 'approved', actor.id)
    expect(
      (await request.get(`/api/v1/posts/${rootId}`).expect(200)).body.post_metrics.count
        .descendants,
    ).toBe(1)
    await resetPostClearance(replyId, actor.id)
    expect(
      (await request.get(`/api/v1/posts/${rootId}`).expect(200)).body.post_metrics.count
        .descendants,
    ).toBe(0)
  })

  it('reads post metrics by the resolved post id so a warm id entry serves a slug request', async () => {
    const creator = await createTestUser()
    const suffix = crypto.randomUUID().slice(0, 8)
    const slug = `metrics-cache-${suffix}`
    const postId = await insertTestPost({
      title: `Metrics cache ${suffix}`,
      slug,
      createdById: creator.id,
      markdown: 'Metrics cache body',
    })
    const cachedMetrics: PostMetrics = {
      __entity_type: 'post_metrics',
      id: postId,
      count: { descendants: 41, children: 7 },
      updated_at: new Date('2026-01-02T03:04:05.000Z'),
      bookmarks: { follow: 0, save: 0 },
      count_capped: { descendants: false, children: false },
      bookmarks_capped: { follow: false, save: false },
    }
    await caches.post_metrics.set(postId, cachedMetrics)

    try {
      const response = await createRequest().get(`/api/v1/posts/${slug}`).expect(200)

      expect(response.body.post.id).toBe(postId)
      expect(response.body.post_metrics).toMatchObject({
        id: postId,
        count: { descendants: 41, children: 7 },
      })
    } finally {
      await caches.post_metrics.delete(postId)
    }
  })
})
