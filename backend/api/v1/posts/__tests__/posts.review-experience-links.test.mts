import { describe, expect, it } from 'vitest'
import { createRequest } from '@voucha/test-helpers/api/server'
import {
  CONTRIBUTING_USER_AGE_MS,
  approveTestPost,
  createTestTopic,
  createTestUserWithAge,
  WEB_PROVENANCE,
} from '@voucha/test-helpers'
import { createPost } from '@services/posts/create'
import getPostTool from '@voucha/mcp/get-post'

describe('review experience links', () => {
  it('persists multiple links and rejects replacements that cross ownership or anonymity', async () => {
    const [author, other] = await Promise.all([
      createTestUserWithAge(CONTRIBUTING_USER_AGE_MS),
      createTestUserWithAge(CONTRIBUTING_USER_AGE_MS),
    ])
    const topic = await createTestTopic({ user: author })
    const experience = {
      post_type: 'experience',
      title: 'A first-hand experience',
      markdown: 'I received a response the following week.',
      experience_template_key: null,
      structured_data: {
        topic_ids: [topic.id],
        outcome_text: 'Received a response',
        application_date: '2026-11-01',
      },
    } as const
    const [first, second, otherExperience, anonymousExperience] = await Promise.all([
      createPost(author, WEB_PROVENANCE, experience),
      createPost(author, WEB_PROVENANCE, { ...experience, title: 'A later experience' }),
      createPost(other, WEB_PROVENANCE, experience),
      createPost(author, WEB_PROVENANCE, { ...experience, is_anonymous: true }),
    ])
    const editor = createRequest()
    await editor.authenticateAs(author)
    const created = await editor
      .post('/api/v1/posts')
      .send({
        post_type: 'review',
        title: 'A review based on two experiences',
        markdown:
          'Both responses arrived within a week, and the instructions prepared me for each step. I could check the application status without calling. The confirmation emails made it easy to keep track of the documents I submitted and the next deadline.',
        review_topic_ratings: [{ topic_id: topic.id, rating: 4 }],
        review_experience_ids: [first.id, second.id],
      })
      .expect(201)
    await Promise.all([first.id, second.id, created.body.post.id].map(id => approveTestPost(id)))
    const path = `/api/v1/posts/${created.body.post.id}`
    const visitor = createRequest()
    const detail = await visitor.get(path).expect(200)
    expect(detail.body.review_linked_experiences).toHaveLength(2)
    expect(detail.body.review_linked_experiences).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: first.id, title: first.title }),
        expect.objectContaining({ id: second.id, title: second.title }),
      ]),
    )

    const followUp = await createPost(author, WEB_PROVENANCE, {
      ...experience,
      title: 'A new follow-up after the review was published',
      follow_up_to_post_id: first.id,
    })
    await approveTestPost(followUp.id)
    const expanded = await visitor.get(path).expect(200)
    expect(expanded.body.review_linked_experiences).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: second.id }),
        expect.objectContaining({
          id: first.id,
          series_preview: [
            expect.objectContaining({ id: followUp.id }),
            expect.objectContaining({ id: first.id }),
          ],
        }),
      ]),
    )
    expect(await getPostTool.function(other)({ post_id: created.body.post.id })).toMatchObject({
      success: true,
      review_linked_experiences: expect.arrayContaining([
        expect.objectContaining({ id: second.id, title: second.title }),
        expect.objectContaining({
          id: first.id,
          title: first.title,
          series_preview: [
            expect.objectContaining({ id: followUp.id, title: followUp.title }),
            expect.objectContaining({ id: first.id, title: first.title }),
          ],
        }),
      ]),
    })

    await editor
      .patch(path)
      .send({ review_experience_ids: [otherExperience.id] })
      .expect(422)
    await editor
      .patch(path)
      .send({ review_experience_ids: [anonymousExperience.id] })
      .expect(422)
    const unchanged = await visitor.get(path).expect(200)
    expect(unchanged.body.review_linked_experiences).toEqual(
      expanded.body.review_linked_experiences,
    )

    await editor.patch(`/api/v1/posts/${second.id}`).send({ is_anonymous: true }).expect(200)
    await editor
      .patch(path)
      .send({ review_experience_ids: [first.id] })
      .expect(200)
    const hidden = await visitor.get(path).expect(200)
    expect(hidden.body.review_linked_experiences).toEqual([
      expect.objectContaining({ id: first.id }),
    ])
    await editor.patch(`/api/v1/posts/${second.id}`).send({ is_anonymous: false }).expect(200)
    const restored = await visitor.get(path).expect(200)
    expect(restored.body.review_linked_experiences).toEqual(expanded.body.review_linked_experiences)

    await editor.patch(path).send({ review_experience_ids: [] }).expect(200)
    const cleared = await visitor.get(path).expect(200)
    expect(cleared.body.review_linked_experiences).toEqual([])
  })

  it('filters linked experiences against their current audience and deletion state', async () => {
    const author = await createTestUserWithAge(CONTRIBUTING_USER_AGE_MS)
    const topic = await createTestTopic({ user: author })
    const experience = await createPost(author, WEB_PROVENANCE, {
      post_type: 'experience',
      title: 'An experience with a changing audience',
      markdown: 'The decision arrived by mail.',
      experience_template_key: null,
      structured_data: {
        topic_ids: [topic.id],
        outcome_text: 'Received the decision',
        application_date: '2026-11-01',
      },
    })
    const review = await createPost(author, WEB_PROVENANCE, {
      post_type: 'review',
      title: 'A review that links to the decision',
      markdown:
        'The instructions made the process easy to follow. The application listed the required documents in advance, and the staff confirmed my submission by email. The wait took longer than expected, but I could check the decision online before the letter arrived.',
      review_topic_ratings: [{ topic_id: topic.id, rating: 4 }],
      review_experience_ids: [experience.id],
    })
    await Promise.all([review.id, experience.id].map(id => approveTestPost(id)))
    const editor = createRequest()
    await editor.authenticateAs(author)
    const visitor = createRequest()
    const reviewPath = `/api/v1/posts/${review.id}`
    const experiencePath = `/api/v1/posts/${experience.id}`
    const initial = await visitor.get(reviewPath).expect(200)
    expect(initial.body.review_linked_experiences).toEqual([
      expect.objectContaining({ id: experience.id }),
    ])

    await editor.patch(experiencePath).send({ broadcast: 'users', privacy: 'private' }).expect(200)
    const privateForVisitor = await visitor.get(reviewPath).expect(200)
    expect(privateForVisitor.body.review_linked_experiences).toEqual([])
    const privateForOwner = await editor.get(reviewPath).expect(200)
    expect(privateForOwner.body.review_linked_experiences).toEqual([
      expect.objectContaining({ id: experience.id }),
    ])

    await editor.delete(experiencePath).expect(204)
    const deleted = await editor.get(reviewPath).expect(200)
    expect(deleted.body.review_linked_experiences).toEqual([])
  })
})
