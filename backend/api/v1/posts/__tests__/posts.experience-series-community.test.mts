import { describe, expect, it } from 'vitest'
import { createRequest } from '@voucha/test-helpers/api/server'
import {
  CONTRIBUTING_USER_AGE_MS,
  createTestMembership,
  createTestUserWithAge,
  insertTestCommunity,
  insertTestCommunityMember,
  insertTestTopic,
} from '@voucha/test-helpers'
import { approveTestPost } from '@voucha/test-helpers/entities/post-clearance'
import { updateTestCommunityPostReviewState } from '@voucha/test-helpers/entities/community-post-reviews'
import { getPostFeedIds } from '@services/feeds'
import { seedExperienceSeries } from '@voucha/test-helpers/experience-series-members'

const management = '/api/v1/my/experience-series'

/** Each test builds only the series it needs: `createExperience` is a full post creation. */
async function createSeriesActors() {
  const [author, follower] = await Promise.all([
    createTestUserWithAge(CONTRIBUTING_USER_AGE_MS),
    createTestUserWithAge(CONTRIBUTING_USER_AGE_MS),
  ])
  const communityOptions = {
    createdById: author.id,
    should_allow_experience_posts: true,
    post_approval_required_at: new Date(),
  }
  const [publicCommunity, topic] = await Promise.all([
    insertTestCommunity(communityOptions),
    insertTestTopic({
      name: `Series community topic ${author.id}`,
      slug: `series-community-topic-${author.id}`,
      createdById: author.id,
    }),
    createTestMembership({ user_id: author.id, plan: 'plus' }),
  ])
  const authorRequest = createRequest()
  const followerRequest = createRequest()
  await Promise.all([
    insertTestCommunityMember({ communityId: publicCommunity.id, userId: author.id }),
    authorRequest.authenticateAs(author),
    followerRequest.authenticateAs(follower),
  ])
  async function createExperience(
    title: string,
    target?: { community: typeof publicCommunity; anchor: string },
  ) {
    const path = target ? `/api/v1/communities/${target.community.slug}/posts` : '/api/v1/posts'
    const { body, status } = await authorRequest.post(path).send({
      post_type: 'experience',
      title,
      markdown: `${title}. I received an update about my application.`,
      declared_language: 'fr',
      experience_template_key: null,
      is_anonymous: true,
      follow_up_to_post_id: target?.anchor,
      ...(target?.community.visibility === 'private' && {
        privacy: 'private',
        broadcast: 'users',
      }),
      structured_data: {
        topic_ids: [topic],
        outcome_text: 'Received an update',
        application_date: '2026-11-02',
      },
    })
    expect(status).toBe(201)
    const id = body.post.id as string
    await approveTestPost(id)
    if (target) {
      await updateTestCommunityPostReviewState({
        communityId: target.community.id,
        postId: id,
        approvedAt: new Date(),
      })
    }
    return id
  }
  return {
    author,
    follower,
    authorRequest,
    followerRequest,
    communityOptions,
    publicCommunity,
    createExperience,
  }
}

describe('experience series community feeds', () => {
  it('delivers followed community updates only when the reader can discover them', async () => {
    const {
      author,
      follower,
      followerRequest,
      communityOptions,
      publicCommunity,
      createExperience,
    } = await createSeriesActors()
    const privateCommunity = await insertTestCommunity({
      ...communityOptions,
      visibility: 'private',
    })
    await insertTestCommunityMember({ communityId: privateCommunity.id, userId: author.id })
    const anchor = await createExperience('Earlier application experience')
    const publicId = await createExperience('Public community update', {
      community: publicCommunity,
      anchor,
    })
    const privateId = await createExperience('Private community update', {
      community: privateCommunity,
      anchor,
    })
    const listing = await createRequest()
      .get(`/api/v1/communities/${publicCommunity.slug}/posts`)
      .expect(200)
    expect(listing.headers['cache-control']).toBe('private, no-store')
    expect(listing.body.posts[publicId].experience_series_preview).toEqual([
      expect.objectContaining({ id: publicId }),
      expect.objectContaining({ id: anchor }),
    ])
    const seriesPath = `/api/v1/bookmarks/experience_series/${anchor}/follow`
    await Promise.all([
      followerRequest.put(seriesPath).expect(200),
      followerRequest.put(`/api/v1/bookmarks/user/${author.id}/follow`).expect(200),
    ])

    const { body } = await followerRequest.get('/api/v1/feeds/posts/any?sort=new').expect(200)
    expect(body.posts[publicId].created_by_id).toBeNull()
    expect(body.posts[publicId].experience_series_preview).toEqual([
      expect.objectContaining({ id: publicId, declared_language: 'fr' }),
      expect.objectContaining({ id: anchor, declared_language: 'fr' }),
    ])
    expect(body.posts).not.toHaveProperty(privateId)
    expect(body.bookmarks ?? {}).not.toHaveProperty(author.id)
    await followerRequest.delete(seriesPath).expect(204)
    const unfollowed = await getPostFeedIds(follower, { feed_type: 'any', sort: 'new' })
    expect(unfollowed.results.map(row => row.entity_id)).not.toContain(publicId)
  })

  it('keeps a followed series manageable after its reports are deleted', async () => {
    const actors = await createSeriesActors()
    const { author, authorRequest, followerRequest, publicCommunity, createExperience } = actors
    const privateCommunity = await insertTestCommunity({
      ...actors.communityOptions,
      visibility: 'private',
    })
    await insertTestCommunityMember({ communityId: privateCommunity.id, userId: author.id })
    const anchor = await createExperience('Earlier application experience')
    const publicId = await createExperience('Public community update', {
      community: publicCommunity,
      anchor,
    })
    // Stays published, so the null title below depends on the follower not being able to see it.
    await createExperience('Private community update', { community: privateCommunity, anchor })
    await followerRequest.put(`/api/v1/bookmarks/experience_series/${anchor}/follow`).expect(200)
    await followerRequest.put(`/api/v1/bookmarks/experience_series/${anchor}/subscribe`).expect(200)
    await authorRequest.delete(`/api/v1/posts/${anchor}`).expect(200)
    const visible = await followerRequest.get(management).expect(200)
    expect(visible.body.results).toEqual([
      expect.objectContaining({ title: 'Public community update', declared_language: 'fr' }),
    ])
    await authorRequest.delete(`/api/v1/posts/${publicId}`).expect(200)
    const hidden = await followerRequest.get(management).expect(200)
    const id = hidden.body.results[0].id as string
    expect(id).not.toBe(anchor)
    expect(hidden.body.results).toEqual([
      {
        id,
        title: null,
        declared_language: null,
        lingua_rs_detected_language: null,
        followed_at: expect.any(String),
        subscribed_at: expect.any(String),
      },
    ])
    expect((await authorRequest.get(management).expect(200)).body.results).toEqual([])
    await authorRequest.delete(`${management}/${id}/subscribe`).expect(204)
    await followerRequest.delete(`${management}/${id}/follow`).expect(204)
    expect((await followerRequest.get(management).expect(200)).body.results).toEqual([
      { ...hidden.body.results[0], followed_at: null },
    ])
  })

  it('paginates followed series, including one whose reports are deleted', async () => {
    const { author, authorRequest, followerRequest } = await createSeriesActors()
    const series = '/api/v1/bookmarks/experience_series'
    const deleted = await seedExperienceSeries(author.id, 'Earlier application experience')
    await followerRequest.put(`${series}/${deleted}/subscribe`).expect(200)
    await authorRequest.delete(`/api/v1/posts/${deleted}`).expect(200)
    const hidden = await followerRequest.get(management).expect(200)
    const id = hidden.body.results[0].id as string
    const other = await seedExperienceSeries(author.id, 'Another application')
    await followerRequest.put(`${series}/${other}/subscribe`).expect(200)
    await followerRequest.put(`${series}/${other}/follow`).expect(200)
    const first = await followerRequest.get(management).query({ limit: 1 }).expect(200)
    const second = await followerRequest
      .get(management)
      .query({ limit: 1, after: first.body.page_info.end_cursor })
      .expect(200)
    expect(first.body.results).toEqual([
      expect.objectContaining({
        title: 'Another application',
        followed_at: expect.any(String),
        subscribed_at: expect.any(String),
      }),
    ])
    expect(second.body.results).toEqual([hidden.body.results[0]])
    expect(second.body.page_info.has_next_page).toBe(false)
    await followerRequest.delete(`${management}/${id}/subscribe`).expect(204)
    expect((await followerRequest.get(management).expect(200)).body.results).toEqual([
      expect.objectContaining({ title: 'Another application', subscribed_at: expect.any(String) }),
    ])
  })
})
