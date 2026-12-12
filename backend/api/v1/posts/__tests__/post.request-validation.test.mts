import { describe, expect, it } from 'vitest'
import { createRequest } from '@voucha/test-helpers/api/server'
import {
  CONTRIBUTING_USER_AGE_MS,
  createTestUser,
  createTestUserWithAge,
  getContributionAdmissionConsumptionCountForTest,
  getContributionAdmissionReservationStateForTest,
  insertTestPost,
  insertTestPostStory,
  insertTestStory,
} from '@voucha/test-helpers'

import { getActiveAgentPrompt } from '@services/classifiers/agent-prompt'
import { updateStoryPostAgentResult } from '@services/posts/update-story-post-agent-result'
import { readStoryPostGeneration } from '@voucha/test-helpers/entities/post-stories'

describe('post request validation', () => {
  it('preserves the coded 400 for a malformed Idempotency-Key', async () => {
    const user = await createTestUserWithAge(CONTRIBUTING_USER_AGE_MS)
    const request = createRequest()
    await request.authenticateAs(user)

    const response = await request
      .post('/api/v1/posts')
      .set('Idempotency-Key', 'not-a-uuid')
      .send({ post_type: 'discussion', title: 'Header parser', markdown: 'Valid body.' })
      .expect(400)

    expect(response.body.message).toBe('Idempotency-Key must be a UUID')
  })

  it('rejects malformed post types without retaining admissions or consuming quota', async () => {
    const user = await createTestUserWithAge(CONTRIBUTING_USER_AGE_MS)
    const request = createRequest()
    await request.authenticateAs(user)

    for (const postType of ['', 'x'.repeat(65), 42]) {
      const idempotencyKey = crypto.randomUUID()
      await request
        .post('/api/v1/posts')
        .set('Idempotency-Key', idempotencyKey)
        .send({
          post_type: postType,
          title: 'Malformed post type',
          markdown: 'Malformed post type content.',
        })
        .expect(422)
      await expect(
        getContributionAdmissionReservationStateForTest({
          actorId: user.id,
          idempotencyKey,
        }),
      ).resolves.toBeNull()
    }

    await expect(
      getContributionAdmissionConsumptionCountForTest(user.id, 'discussion'),
    ).resolves.toBe(0)
  })

  it('rejects an authorized malformed create title', async () => {
    const user = await createTestUserWithAge(CONTRIBUTING_USER_AGE_MS)
    const request = createRequest()
    await request.authenticateAs(user)

    await request
      .post('/api/v1/posts')
      .send({ post_type: 'discussion', title: 42, markdown: 'Malformed title content.' })
      .expect(422)
  })

  it('rejects an owner-visible malformed patch without changing the title', async () => {
    const owner = await createTestUser()
    const title = `Original title ${crypto.randomUUID()}`
    const postId = await insertTestPost({
      title,
      slug: `owner-malformed-patch-${crypto.randomUUID()}`,
      createdById: owner.id,
      markdown: 'Owner malformed patch content.',
    })
    const request = createRequest()
    await request.authenticateAs(owner)

    await request.patch(`/api/v1/posts/${postId}`).send({ title: 42 }).expect(422)

    expect((await request.get(`/api/v1/posts/${postId}`).expect(200)).body.post.title).toBe(title)
  })

  it('masks an inaccessible private post before malformed patch diagnostics', async () => {
    const owner = await createTestUser()
    const viewer = await createTestUser()
    const postId = await insertTestPost({
      title: `Private patch ${crypto.randomUUID()}`,
      slug: `private-malformed-patch-${crypto.randomUUID()}`,
      createdById: owner.id,
      markdown: 'Private malformed patch content.',
      privacy: 'private',
      broadcast: 'followers',
    })
    const request = createRequest()
    await request.authenticateAs(viewer)

    await request.patch(`/api/v1/posts/${postId}`).send({ title: 42 }).expect(404)
  })

  it('allows an administrator to update ai_summary_markdown', async () => {
    const admin = await createTestUser({ administrator: true })
    const owner = await createTestUser()
    const postId = await insertTestPost({
      title: `AI summary ${crypto.randomUUID()}`,
      slug: `ai-summary-${crypto.randomUUID()}`,
      createdById: owner.id,
      markdown: 'AI summary test content.',
    })
    const request = createRequest()
    await request.authenticateAs(admin)

    await request
      .patch(`/api/v1/posts/${postId}`)
      .send({ ai_summary_markdown: 'Administrator supplied summary.' })
      .expect(200)

    expect(
      (await request.get(`/api/v1/posts/${postId}`).expect(200)).body.post.ai_summary_markdown,
    ).toBe('Administrator supplied summary.')
  })

  it('clears story generation attribution only when an administrator replaces the summary', async () => {
    const admin = await createTestUser({ administrator: true })
    const story = await insertTestStory()
    const postId = await insertTestPost({
      title: 'Generated story',
      slug: `story-${crypto.randomUUID()}`,
      createdById: admin.id,
      postType: 'story',
      markdown: '',
    })
    await insertTestPostStory(postId, story.id, admin.id)
    const { promptVersionId, selection } = await getActiveAgentPrompt('story-post')
    await updateStoryPostAgentResult(postId, '', 'Generated summary.', {
      promptVersionId,
      resolvedModel: selection.model,
    })
    const request = createRequest()
    await request.authenticateAs(admin)
    const path = `/api/v1/posts/${postId}`
    await request.patch(path).send({ ai_summary_markdown: 'Generated summary.' }).expect(200)
    expect(await readStoryPostGeneration(postId)).toEqual({
      prompt_version_id: promptVersionId,
      resolved_model: selection.model,
    })
    await request.patch(path).send({ ai_summary_markdown: 'Corrected summary.' }).expect(200)
    expect(await readStoryPostGeneration(postId)).toEqual({
      prompt_version_id: null,
      resolved_model: null,
    })
  })

  it('returns 403 for a non-admin ai_summary_markdown update before malformed diagnostics', async () => {
    const owner = await createTestUser()
    const postId = await insertTestPost({
      title: `AI summary non-admin ${crypto.randomUUID()}`,
      slug: `ai-summary-non-admin-${crypto.randomUUID()}`,
      createdById: owner.id,
      markdown: 'AI summary non-admin test content.',
    })
    const request = createRequest()
    await request.authenticateAs(owner)

    await request.patch(`/api/v1/posts/${postId}`).send({ ai_summary_markdown: 42 }).expect(403)
  })
})
