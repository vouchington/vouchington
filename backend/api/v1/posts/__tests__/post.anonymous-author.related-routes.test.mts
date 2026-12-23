import { randomBytes } from 'node:crypto'

import { beforeAll, describe, expect, it } from 'vitest'

import { createRequest } from '@voucha/test-helpers/api/server'
import {
  createEntityRelationWithElection,
  createTestRssFeedItemWithUrl,
  createTestRssFeedWithTiming,
  createTestTopic,
  createTestUser,
  insertEntityRelation,
  insertTestCommunity,
  insertTestCommunityListItem,
  insertTestCommunityMember,
  insertTestPost,
  getTestPostReviewVersion,
} from '@voucha/test-helpers'
import { createCommunityPostFixture } from '@voucha/test-helpers/services/posts/test-support'
import { getRssFeedItemByIdCachedBatch } from '@services/entity-fetch'
import { approvePublication } from '@services/communities/publications/moderate'
import type { PrivateUser } from '@services/users/types'

const suffix = randomBytes(6).toString('hex')

let author: PrivateUser
let owner: PrivateUser
let reader: PrivateUser
let administrator: PrivateUser
let communitySlug: string
let feedId: string
let relatedPostId: string
let publishedPostId: string
let pendingPostId: string

async function getAs(user: PrivateUser | null, path: string) {
  const request = createRequest()
  if (user) await request.authenticateAs(user)
  return request.get(path).expect(200)
}

const HIDDEN_AUTHOR = { is_anonymous: true, created_by_id: null, created_by: null }

describe('anonymous post authors on routes that list or embed posts', () => {
  beforeAll(async () => {
    ;[author, owner, reader, administrator] = await Promise.all([
      createTestUser(),
      createTestUser(),
      createTestUser(),
      createTestUser({ administrator: true }),
    ])

    relatedPostId = await insertTestPost({
      title: `Anonymous related ${suffix}`,
      slug: `anonymous-related-${suffix}`,
      createdById: author.id,
      markdown: 'Anonymous related post',
      isAnonymous: true,
    })
    feedId = await createTestRssFeedWithTiming((await createTestTopic()).id)
    const item = await createTestRssFeedItemWithUrl(feedId)
    const [feedItem] = await getRssFeedItemByIdCachedBatch([item.id])
    await createEntityRelationWithElection(relatedPostId, feedItem!.url!.id, author.id, 1)

    communitySlug = `anonymous-authors-${suffix}`
    const community = await insertTestCommunity({
      createdById: owner.id,
      slug: communitySlug,
      visibility: 'public',
      post_approval_required_at: new Date(),
    })
    await insertTestCommunityMember({ communityId: community.id, userId: owner.id, role: 'owner' })
    await insertTestCommunityMember({ communityId: community.id, userId: author.id })
    await insertTestCommunityListItem({
      communityId: community.id,
      itemType: 'post',
      entityId: relatedPostId,
    })
    const published = await createCommunityPostFixture(author, community.id, { is_anonymous: true })
    await approvePublication(owner, community.id, published.id, {
      reviewVersion: await getTestPostReviewVersion(published.id),
    })
    publishedPostId = published.id
    pendingPostId = (await createCommunityPostFixture(author, community.id, { is_anonymous: true }))
      .id

    await insertEntityRelation('relation__user__save__post', reader.id, relatedPostId)
  })

  it.each([
    ['a signed-out visitor', () => null],
    ['another member', () => reader],
  ])('hides the author in community posts from %s', async (_viewer, viewer) => {
    const { body } = await getAs(viewer(), `/api/v1/communities/${communitySlug}/posts`)
    expect(body.posts[publishedPostId]).toMatchObject(HIDDEN_AUTHOR)
  })

  it.each([
    ['a signed-out visitor', () => null],
    ['another member', () => reader],
  ])('hides the author in community list items from %s', async (_viewer, viewer) => {
    const { body } = await getAs(viewer(), `/api/v1/communities/${communitySlug}/list-items/posts`)
    expect(body.posts[relatedPostId]).toMatchObject(HIDDEN_AUTHOR)
  })

  it('hides the author of a pending post from community moderators', async () => {
    const { body } = await getAs(owner, `/api/v1/communities/${communitySlug}/posts/pending`)
    expect(body.posts[pendingPostId]).toMatchObject(HIDDEN_AUTHOR)
  })

  it('hides the author in a saved-posts collection', async () => {
    const { body } = await getAs(reader, `/api/v1/users/${reader.id}/posts/saved`)
    expect(
      body.results.find((post: Record<string, unknown>) => post.id === relatedPostId),
    ).toMatchObject(HIDDEN_AUTHOR)
  })

  it('hides the author in discussions related to RSS items', async () => {
    const { body } = await getAs(reader, `/api/v1/rss-feed-items?rss_feeds=${feedId}`)
    expect(body.posts[relatedPostId]).toMatchObject(HIDDEN_AUTHOR)
  })

  it('still names the author to the author and to an administrator', async () => {
    for (const viewer of [author, administrator]) {
      const { body } = await getAs(viewer, `/api/v1/communities/${communitySlug}/list-items/posts`)
      expect(body.posts[relatedPostId]).toMatchObject({ created_by_id: author.id })
    }
  })
})
