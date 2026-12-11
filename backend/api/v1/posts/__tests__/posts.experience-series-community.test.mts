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
import { insertTestExperience } from '@voucha/test-helpers/entities/experiences'
import { approveTestPost } from '@voucha/test-helpers/entities/post-clearance'
import { updateTestCommunityPostReviewState } from '@voucha/test-helpers/entities/community-post-reviews'
import { getPostFeedIds } from '@services/feeds'

describe('experience series community feeds', () => {
  it('delivers followed community updates only when the reader can discover them', async () => {
    const [author, follower] = await Promise.all([
      createTestUserWithAge(CONTRIBUTING_USER_AGE_MS),
      createTestUserWithAge(CONTRIBUTING_USER_AGE_MS),
    ])
    const communityOptions = {
      createdById: author.id,
      should_allow_experience_posts: true,
      post_approval_required_at: new Date(),
    }
    const [publicCommunity, privateCommunity, topic, anchor] = await Promise.all([
      insertTestCommunity(communityOptions),
      insertTestCommunity({ ...communityOptions, visibility: 'private' }),
      insertTestTopic({
        name: `Series community topic ${author.id}`,
        slug: `series-community-topic-${author.id}`,
        createdById: author.id,
      }),
      insertTestExperience({
        title: 'Earlier application experience',
        slug: `series-community-anchor-${author.id}`,
        createdById: author.id,
        subjectIndividualId: author.individual_id,
      }),
      createTestMembership({ user_id: author.id, plan: 'plus' }),
    ])
    const authorRequest = createRequest()
    const followerRequest = createRequest()
    await Promise.all([
      insertTestCommunityMember({ communityId: publicCommunity.id, userId: author.id }),
      insertTestCommunityMember({ communityId: privateCommunity.id, userId: author.id }),
      authorRequest.authenticateAs(author),
      followerRequest.authenticateAs(follower),
    ])
    async function createFollowUp(community: typeof publicCommunity, title: string) {
      const { body, status } = await authorRequest
        .post(`/api/v1/communities/${community.slug}/posts`)
        .send({
          post_type: 'experience',
          title,
          markdown: `${title}. I received an update about my application.`,
          experience_template_key: null,
          follow_up_to_post_id: anchor,
          ...(community.visibility === 'private' && { privacy: 'private', broadcast: 'users' }),
          structured_data: {
            topic_ids: [topic],
            outcome_text: 'Received an update',
            application_date: '2026-11-02',
          },
        })
      expect(status).toBe(201)
      const id = body.post.id as string
      await Promise.all([
        approveTestPost(id),
        updateTestCommunityPostReviewState({
          communityId: community.id,
          postId: id,
          approvedAt: new Date(),
        }),
      ])
      return id
    }
    const publicId = await createFollowUp(publicCommunity, 'Public community update')
    const privateId = await createFollowUp(privateCommunity, 'Private community update')
    const seriesPath = `/api/v1/bookmarks/experience_series/${anchor}/follow`
    await followerRequest.put(seriesPath).expect(200)

    const { results } = await getPostFeedIds(follower, { feed_type: 'any', sort: 'new' })
    const postIds = results.map(row => row.entity_id)
    expect(postIds).toContain(publicId)
    expect(postIds).not.toContain(privateId)
    await followerRequest.delete(seriesPath).expect(204)
    const unfollowed = await getPostFeedIds(follower, { feed_type: 'any', sort: 'new' })
    expect(unfollowed.results.map(row => row.entity_id)).not.toContain(publicId)
  })
})
