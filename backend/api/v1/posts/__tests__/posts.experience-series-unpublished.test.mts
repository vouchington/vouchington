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

describe('an experience series with a report waiting for community approval', () => {
  it('offers its author no following from the waiting report', async () => {
    const author = await createTestUserWithAge(CONTRIBUTING_USER_AGE_MS)
    const [community, topic] = await Promise.all([
      insertTestCommunity({
        createdById: author.id,
        should_allow_experience_posts: true,
        post_approval_required_at: new Date(),
      }),
      insertTestTopic({
        name: `Waiting series topic ${author.id}`,
        slug: `waiting-series-topic-${author.id}`,
        createdById: author.id,
      }),
      createTestMembership({ user_id: author.id, plan: 'plus' }),
    ])
    const request = createRequest()
    await Promise.all([
      insertTestCommunityMember({ communityId: community.id, userId: author.id }),
      request.authenticateAs(author),
    ])
    const create = async (path: string, title: string, anchorId?: string) => {
      const { body } = await request
        .post(path)
        .send({
          post_type: 'experience',
          title,
          markdown: `${title}. I received an update about my application.`,
          experience_template_key: null,
          is_anonymous: true,
          follow_up_to_post_id: anchorId,
          structured_data: {
            topic_ids: [topic],
            outcome_text: 'Received an update',
            application_date: '2026-11-02',
          },
        })
        .expect(201)
      const id = body.post.id as string
      await approveTestPost(id)
      return id
    }
    const anchorId = await create('/api/v1/posts', 'Application sent')
    const waitingId = await create(
      `/api/v1/communities/${community.slug}/posts`,
      'Application answered',
      anchorId,
    )

    const waiting = await request.get(`/api/v1/posts/${waitingId}`).expect(200)
    expect(waiting.body.community_review_state).toBe('pending_approval')
    expect(waiting.body.post.experience_series_neighbors.previous).toMatchObject([{ id: anchorId }])
    expect(waiting.body.post.can_follow_experience_series).toBeUndefined()

    const published = await request.get(`/api/v1/posts/${anchorId}`).expect(200)
    expect(published.body.post.can_follow_experience_series).toBe(true)
  })
})
