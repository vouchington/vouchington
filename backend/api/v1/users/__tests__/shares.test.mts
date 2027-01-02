import { describe, expect, it, onTestFinished, vi } from 'vitest'
import * as provider from '@modules/openai-utils/moderate'
import { createRequest } from '@voucha/test-helpers/api/server'
import {
  createTestPost,
  createOpenAIModerationResponse,
  createTestUser,
  followUser,
  blockUser,
  createTestTopic,
  createTestRssFeedWithTiming,
  createTestRssFeedItemWithUrl,
  softDeleteRssFeedItemsForTest,
} from '@voucha/test-helpers'
import {
  sharePostWithFollowers,
  sendPostToFollowers,
  shareRssFeedItemWithFollowers,
} from '@services/follower-distributions'
import { getPostByAny } from '@services/posts/get'
import { updatePost } from '@services/posts/update'
import { deleteShare } from '@services/follower-distributions/delete'

describe('profile shares', () => {
  it('lets only the sharer page past and remove a redacted share when a post becomes private', async () => {
    const [owner, author, topic] = await Promise.all([
      createTestUser(),
      createTestUser(),
      createTestTopic(),
    ])
    const feedId = await createTestRssFeedWithTiming(topic.id)
    const [item, post] = await Promise.all([
      createTestRssFeedItemWithUrl(feedId),
      createTestPost({ user: author, privacy: 'public' }),
    ])
    await shareRssFeedItemWithFollowers(owner, item.id)
    const check = vi
      .spyOn(provider, 'requestOpenAIModeration')
      .mockResolvedValueOnce(createOpenAIModerationResponse())
    onTestFinished(() => check.mockRestore())
    const note = 'Worth reading'
    const { distribution_id } = await sharePostWithFollowers(owner, post.id, note)
    expect(check).toHaveBeenCalled()
    const path = `/api/v1/users/${owner.id}/shares`
    const before = await createRequest().get(path).expect(200)
    expect(before.body.results).toMatchObject([
      { entity_type: 'post', entity_id: post.id, post_type: post.post_type },
      { entity_type: 'rss_feed_item', entity_id: item.id },
    ])
    for (const share of before.body.results) expect(share).not.toHaveProperty('path')
    expect(before.body.results[1]).not.toHaveProperty('post_type')
    expect(before.body.posts[post.id]).toMatchObject({ id: post.id })
    expect(before.body.rss_feed_items[item.id]).toMatchObject({ data: { title: item.title } })
    expect(before.body).not.toHaveProperty('bookmarks')
    expect(before.body).not.toHaveProperty('rss_feed_bookmarks')
    expect(before.body).not.toHaveProperty('election_votes')
    expect(before.body).not.toHaveProperty('bookmark_batch_limit')
    const ownerRequest = createRequest()
    await ownerRequest.authenticateAs(owner)
    const ownerPage = await ownerRequest.get(path).expect(200)
    expect(ownerPage.body.posts[post.id]).toMatchObject({ id: post.id })
    expect(ownerPage.body.rss_feed_items[item.id]).toMatchObject({ id: item.id })
    expect(ownerPage.body.bookmark_batch_limit).toBeGreaterThan(0)
    const persisted = await getPostByAny(post.id)
    await updatePost(author, persisted!, { broadcast: 'followers', privacy: 'private' })
    const after = await createRequest().get(path).expect(200)
    expect(after.body.posts).toEqual({})
    expect(after.body.posts_metrics).toEqual({})
    expect(after.body.post_elections).toEqual({})
    expect(after.body.results).toMatchObject([
      {
        entity_id: item.id,
        entity_type: 'rss_feed_item',
        title: item.title,
      },
    ])
    const mine = createRequest()
    const other = createRequest()
    await Promise.all([mine.authenticateAs(owner), other.authenticateAs(author)])
    const withdrawal = `/api/v1/shares/${distribution_id}`
    await other.delete(withdrawal).expect(404)
    const page = await mine.get(path).query({ limit: 1 }).expect(200)
    expect(page.body.results).toEqual([
      { id: distribution_id, shared_at: before.body.results[0].shared_at, note, unavailable: true },
    ])
    expect(page.body.page_info.has_next_page).toBe(true)
    const next = await mine.get(path).query({ after: page.body.page_info.end_cursor }).expect(200)
    expect(next.body.results).toEqual(after.body.results)
    await mine.delete(withdrawal).expect(204)
    const removed = await mine.get(path).expect(200)
    expect(removed.body.results).toEqual(after.body.results)
  })

  it.each([
    ['everyone', 200, 200, 200],
    ['users', 404, 200, 200],
    ['followers', 404, 200, 404],
    ['mutual_followers', 404, 404, 404],
    ['nobody', 404, 404, 404],
  ] as const)(
    'applies %s for anonymous visitors, followers and strangers',
    async (audience, anonymousStatus, followerStatus, strangerStatus) => {
      const [owner, follower, stranger] = await Promise.all([
        createTestUser(),
        createTestUser(),
        createTestUser(),
      ])
      await followUser(follower, owner)
      const path = `/api/v1/users/${owner.id}/shares`
      const mine = createRequest()
      const friend = createRequest()
      const other = createRequest()
      await Promise.all([
        mine.authenticateAs(owner),
        friend.authenticateAs(follower),
        other.authenticateAs(stranger),
      ])
      await mine
        .patch(`/api/v1/users/${owner.id}`)
        .send({ shares_visibility: audience })
        .expect(200)
      const page = await mine.get(path).expect(200)
      expect(page.body.shares_visibility).toBe(audience)
      expect(page.headers['cache-control']).toContain('no-store')
      await createRequest().get(path).expect(anonymousStatus)
      await friend.get(path).expect(followerStatus)
      await other.get(path).expect(strangerStatus)
      if (audience === 'mutual_followers') {
        await followUser(owner, follower)
        await friend.get(path).expect(200)
      }
    },
  )

  it('pages zero-follower shares, excludes selected sends and honors removal and blocks', async () => {
    const [owner, author, viewer] = await Promise.all([
      createTestUser(),
      createTestUser(),
      createTestUser(),
    ])
    const first = await createTestPost({ user: author, privacy: 'public' })
    const second = await createTestPost({ user: author, privacy: 'public' })
    const old = await sharePostWithFollowers(owner, first.id)
    const recent = await sharePostWithFollowers(owner, second.id)
    await followUser(viewer, owner)
    await sendPostToFollowers(owner, first.id, {
      audience: 'selected_followers',
      recipient_user_ids: [viewer.id],
    })
    const path = `/api/v1/users/${owner.id}/shares`
    const request = createRequest()
    await request.authenticateAs(viewer)
    const page = await request.get(path).query({ limit: 1 }).expect(200)
    expect(page.body.results).toMatchObject([{ id: recent.distribution_id, entity_id: second.id }])
    expect(Object.keys(page.body.posts)).toEqual([second.id])
    const next = await request
      .get(path)
      .query({ after: page.body.page_info.end_cursor })
      .expect(200)
    expect(next.body.results).toMatchObject([{ id: old.distribution_id }])
    await deleteShare(owner.id, recent.distribution_id)
    const fresh = await createRequest().get(path).expect(200)
    expect(fresh.body.results).toMatchObject([{ id: old.distribution_id }])
    await blockUser(owner, viewer)
    await request.get(path).expect(404)
  })

  it('fills each page past hidden posts and news items', async () => {
    const [owner, author, topic] = await Promise.all([
      createTestUser(),
      createTestUser(),
      createTestTopic(),
    ])
    const feedId = await createTestRssFeedWithTiming(topic.id)
    const [item, hiddenItem, visiblePost, hiddenPost, newestHiddenPost] = await Promise.all([
      createTestRssFeedItemWithUrl(feedId),
      createTestRssFeedItemWithUrl(feedId),
      createTestPost({ user: author, privacy: 'public' }),
      createTestPost({ user: author, privacy: 'public' }),
      createTestPost({ user: author, privacy: 'public' }),
    ])
    const oldest = await shareRssFeedItemWithFollowers(owner, item.id)
    await sharePostWithFollowers(owner, hiddenPost.id)
    await shareRssFeedItemWithFollowers(owner, hiddenItem.id)
    const middle = await sharePostWithFollowers(owner, visiblePost.id)
    await sharePostWithFollowers(owner, newestHiddenPost.id)
    await softDeleteRssFeedItemsForTest([hiddenItem.id])
    for (const post of [hiddenPost, newestHiddenPost]) {
      const persisted = await getPostByAny(post.id)
      await updatePost(author, persisted!, { broadcast: 'followers', privacy: 'private' })
    }
    const path = `/api/v1/users/${owner.id}/shares`
    const page = await createRequest().get(path).query({ limit: 1 }).expect(200)
    expect(page.body.results).toMatchObject([{ id: middle.distribution_id }])
    expect(page.body.page_info.has_next_page).toBe(true)
    const next = await createRequest()
      .get(path)
      .query({ limit: 1, after: page.body.page_info.end_cursor })
      .expect(200)
    expect(next.body.results).toMatchObject([{ id: oldest.distribution_id }])
    expect(next.body.page_info.has_next_page).toBe(false)
  })
})
