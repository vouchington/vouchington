import { describe, expect, it } from 'vitest'
import { createRequest } from '@voucha/test-helpers/api/server'
import { createLinkedReview } from '@voucha/test-helpers/api/review-experience-links'
import {
  CONTRIBUTING_USER_AGE_MS,
  approveTestPost,
  createRandomString,
  createTestTopic,
  createTestUserWithAge,
  insertTestCommunity,
  insertTestCommunityMember,
  setTestPostClearanceStatus,
  WEB_PROVENANCE,
  getTestPostReviewVersion,
} from '@voucha/test-helpers'
import { createCommunityPostFixture } from '@voucha/test-helpers/services/posts/test-support'
import { createPost } from '@services/posts/create'
import { overridePublication } from '@services/communities'
import getPostTool from '@voucha/mcp/get-post'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import { postContentLimitsConfig } from '@services/post-content-limits'

describe('review experience links', () => {
  it('shows both links and expands follow-ups in public and MCP detail', async () => {
    const [{ reviewId, author, visitor, experience, first, second, path }, other] =
      await Promise.all([createLinkedReview(), createTestUserWithAge(CONTRIBUTING_USER_AGE_MS)])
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

    expect(await getPostTool.function(other)({ post_id: reviewId })).toMatchObject({
      success: true,
      review_linked_experiences: expect.arrayContaining([
        expect.objectContaining({
          id: second.id,
          title: expect.stringContaining('<external-content'),
        }),
        expect.objectContaining({
          id: first.id,
          title: expect.stringContaining('<external-content'),
          series_preview: [
            expect.objectContaining({
              id: followUp.id,
              title: expect.stringContaining('<external-content'),
            }),
            expect.objectContaining({
              id: first.id,
              title: expect.stringContaining('<external-content'),
            }),
          ],
        }),
      ]),
    })
  })

  it('keeps both links when replacements cross ownership or anonymity', async () => {
    const [{ author, editor, visitor, experience, path }, other] = await Promise.all([
      createLinkedReview(),
      createTestUserWithAge(CONTRIBUTING_USER_AGE_MS),
    ])

    const [otherExperience, anonymousExperience] = await Promise.all([
      createPost(other, WEB_PROVENANCE, experience),
      createPost(author, WEB_PROVENANCE, { ...experience, is_anonymous: true }),
    ])
    const detail = await visitor.get(path).expect(200)
    expect(detail.body.review_linked_experiences).toHaveLength(2)
    await editor
      .patch(path)
      .send({ review_experience_ids: [otherExperience.id] })
      .expect(422)
    await editor
      .patch(path)
      .send({ review_experience_ids: [anonymousExperience.id] })
      .expect(422)
    const unchanged = await visitor.get(path).expect(200)
    expect(unchanged.body.review_linked_experiences).toEqual(detail.body.review_linked_experiences)
  })

  it('preserves a hidden link for the author until anonymity matches again', async () => {
    const [{ editor, visitor, first, second, path }, other] = await Promise.all([
      createLinkedReview(),
      createTestUserWithAge(CONTRIBUTING_USER_AGE_MS),
    ])
    const detail = await visitor.get(path).expect(200)
    expect(detail.body.review_linked_experiences).toHaveLength(2)
    await editor.patch(`/api/v1/posts/${second.id}`).send({ is_anonymous: true }).expect(200)
    await editor
      .patch(path)
      .send({ review_experience_ids: [first.id] })
      .expect(200)
    const hidden = await visitor.get(path).expect(200)
    expect(hidden.body.review_linked_experiences).toEqual([
      expect.objectContaining({ id: first.id }),
    ])
    expect(hidden.body.review_other_anonymity_experiences).toBeUndefined()
    expect(hidden.body.review_saved_experience_link_count).toBeUndefined()
    const editorDetail = await editor.get(path).expect(200)
    expect(editorDetail.body.review_saved_experience_link_count).toBe(2)
    expect(editorDetail.body.review_other_anonymity_experiences).toEqual([
      expect.objectContaining({ id: second.id, title: second.title }),
    ])
    const otherEditor = createRequest()
    await otherEditor.authenticateAs(other)
    const otherDetail = await otherEditor.get(path).expect(200)
    expect(otherDetail.body.review_other_anonymity_experiences).toBeUndefined()
    await editor.patch(`/api/v1/posts/${second.id}`).send({ is_anonymous: false }).expect(200)
    const restored = await visitor.get(path).expect(200)
    expect(restored.body.review_linked_experiences).toEqual(detail.body.review_linked_experiences)

    await editor.patch(path).send({ is_anonymous: true }).expect(200)
    await editor.patch(path).send({ is_anonymous: false, review_experience_ids: [] }).expect(200)
    const cleared = await visitor.get(path).expect(200)
    expect(cleared.body.review_linked_experiences).toEqual([])
  })

  it('allows removals but rejects swaps above a lowered link limit', async () => {
    const { author, editor, visitor, experience, first, second, path } = await createLinkedReview()
    const third = await createPost(author, WEB_PROVENANCE, {
      ...experience,
      title: 'A third experience',
    })
    await approveTestPost(third.id)
    const detail = await visitor.get(path).expect(200)
    expect(detail.body.review_linked_experiences).toHaveLength(2)
    await editor
      .patch(path)
      .send({ review_experience_ids: [first.id, second.id, third.id] })
      .expect(200)
    const restoreLimit = overrideDynamicConfigFieldsForTest(postContentLimitsConfig, {
      review_experience_links_max_items: 1,
    })
    try {
      const aboveNewLimit = await visitor.get(path).expect(200)
      expect(aboveNewLimit.body.review_linked_experiences).toHaveLength(3)
      await editor
        .patch(path)
        .send({ review_experience_ids: [first.id, second.id] })
        .expect(200)
      await editor
        .patch(path)
        .send({ review_experience_ids: [first.id, third.id] })
        .expect(422)
      const afterRemoval = await visitor.get(path).expect(200)
      expect(afterRemoval.body.review_linked_experiences).toEqual(
        detail.body.review_linked_experiences,
      )
      await editor
        .patch(path)
        .send({ review_experience_ids: [first.id] })
        .expect(200)
    } finally {
      restoreLimit()
    }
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
    const reviewSlug = `review-link-rejection-${crypto.randomUUID()}`
    const review = await createPost(author, WEB_PROVENANCE, {
      post_type: 'review',
      title: 'A review that links to the decision',
      slug: reviewSlug,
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
    expect(initial.headers['cache-control']).toBe('private, no-store')
    expect(initial.body.review_linked_experiences).toMatchObject([{ id: experience.id }])

    await editor.patch(experiencePath).send({ archive: true }).expect(200)
    const archived = await editor.get(reviewPath).expect(200)
    expect(archived.body.review_linked_experiences).toMatchObject([{ id: experience.id }])
    expect(archived.body.review_editable_linked_experiences).toEqual([])
    expect(archived.body.review_saved_experience_link_count).toBe(1)
    await editor
      .patch(reviewPath)
      .send({ review_experience_ids: [experience.id] })
      .expect(422)
    await editor.patch(reviewPath).send({ review_experience_ids: [] }).expect(200)
    await editor.patch(experiencePath).send({ archive: false }).expect(200)
    const restored = await editor.get(reviewPath).expect(200)
    expect(restored.body.review_editable_linked_experiences).toMatchObject([{ id: experience.id }])

    await editor.patch(experiencePath).send({ broadcast: 'users', privacy: 'private' }).expect(200)
    const privateForVisitor = await visitor.get(reviewPath).expect(200)
    expect(privateForVisitor.headers['cache-control']).toBe('private, no-store')
    expect(privateForVisitor.body.review_linked_experiences).toEqual([])
    const privateForOwner = await editor.get(reviewPath).expect(200)
    expect(privateForOwner.body.review_linked_experiences).toMatchObject([{ id: experience.id }])

    await setTestPostClearanceStatus(review.id, 'rejected', author.id)
    const rejectedForOwner = await editor.get(reviewPath).expect(200)
    expect(rejectedForOwner.body.review_editable_linked_experiences).toHaveLength(1)
    await visitor.get(`/api/v1/posts/${reviewSlug}`).expect(404)

    await editor.delete(experiencePath).expect(200, { outcome: 'deleted' })
    const deleted = await editor.get(reviewPath).expect(200)
    expect(deleted.body.review_linked_experiences).toEqual([])
  })

  it('lets a staff author remove an unpublished community experience they can read', async () => {
    const author = await createTestUserWithAge(CONTRIBUTING_USER_AGE_MS, {
      extraRoles: ['moderator'],
    })
    const [topic, community] = await Promise.all([
      createTestTopic({ user: author }),
      insertTestCommunity({
        createdById: author.id,
        slug: `link-moderation-${createRandomString(8)}`,
        post_approval_required_at: new Date(),
      }),
    ])
    await insertTestCommunityMember({ communityId: community.id, userId: author.id, role: 'owner' })
    const experience = await createCommunityPostFixture(author, community.id, {
      post_type: 'experience',
      experience_template_key: null,
      structured_data: {
        topic_ids: [topic.id],
        outcome_text: 'Received a decision',
        application_date: '2026-11-01',
      },
    })
    const review = await createPost(author, WEB_PROVENANCE, {
      post_type: 'review',
      title: 'A review of the application process',
      markdown:
        'The instructions described the documents to submit and how to follow the progress. I received a confirmation email and could check the application online. The staff later explained the decision and shared the timeline for the next step.',
      review_topic_ratings: [{ topic_id: topic.id, rating: 4 }],
      review_experience_ids: [experience.id],
    })
    await approveTestPost(review.id)
    await overridePublication(author, community.id, experience.id, {
      action: 'approve',
      reasonCode: 'staff_approved',
      reviewVersion: await getTestPostReviewVersion(experience.id),
    })
    await overridePublication(author, community.id, experience.id, {
      action: 'unpublish',
      reasonCode: 'staff_unpublished',
    })

    const editor = createRequest()
    await editor.authenticateAs(author)
    const reviewPath = `/api/v1/posts/${review.id}`
    const before = await editor.get(reviewPath).expect(200)
    expect(before.body.review_linked_experiences).toEqual([
      expect.objectContaining({ id: experience.id }),
    ])
    await editor.patch(reviewPath).send({ review_experience_ids: [] }).expect(200)
    const after = await editor.get(reviewPath).expect(200)
    expect(after.body.review_linked_experiences).toEqual([])
  })
})
