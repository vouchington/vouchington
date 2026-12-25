import { randomBytes } from 'node:crypto'
import { describe, it, expect } from 'vitest'
import {
  createRandomString,
  createTestUser,
  insertTestCommunity,
  insertTestCommunityAgentPrompt,
  insertTestCommunityMember,
  setPostLLMModerationContentSha256,
  updateTestCommunityPostReviewState,
} from '@voucha/test-helpers'
import { holdTestCommunityPost } from '@voucha/test-helpers/entities/community-automod-effects'
import { createRequest } from '@voucha/test-helpers/api/server'
import { createCommunityPostFixture } from '@voucha/test-helpers/services/posts/test-support'

describe('community posts automod holds', () => {
  const listedIds = async (request: ReturnType<typeof createRequest>, path: string) =>
    (await request.get(path).expect(200)).body.results.map((result: { id: string }) => result.id)

  it('leaves the community feed and the post page until a moderator approves it', async () => {
    const [owner, author, stranger] = await Promise.all([
      createTestUser(),
      createTestUser(),
      createTestUser(),
    ])
    const community = await insertTestCommunity({ createdById: owner.id, visibility: 'public' })
    await Promise.all([
      insertTestCommunityMember({ communityId: community.id, userId: owner.id, role: 'owner' }),
      insertTestCommunityMember({ communityId: community.id, userId: author.id }),
    ])
    const rule = await insertTestCommunityAgentPrompt({
      communityId: community.id,
      createdById: owner.id,
      prompt: 'No advertising',
    })
    const { id: postId } = await createCommunityPostFixture(author, community.id, {
      title: `Held post ${createRandomString(8)}`,
      markdown: 'Content a rule will hold.',
    })
    const contentSha256 = randomBytes(32)
    await setPostLLMModerationContentSha256(postId, contentSha256)
    // Signed-in viewers read live; anonymous reads are cached until the publication worker runs.
    const [outsider, moderator, writer] = [createRequest(), createRequest(), createRequest()]
    await Promise.all([
      outsider.authenticateAs(stranger),
      moderator.authenticateAs(owner),
      writer.authenticateAs(author),
    ])
    const feed = `/api/v1/communities/${community.slug}/posts`
    expect(await listedIds(outsider, feed)).toContain(postId)
    await outsider.get(`/api/v1/posts/${postId}`).expect(200)

    await holdTestCommunityPost({
      communityId: community.id,
      postId,
      contentSha256,
      ruleId: rule.id,
      ruleText: rule.prompt,
    })

    expect(await listedIds(outsider, feed)).not.toContain(postId)
    expect(await listedIds(writer, feed)).not.toContain(postId)
    await outsider.get(`/api/v1/posts/${postId}`).expect(404)
    // Its author can open a held post, as they can one that was never approved.
    const waiting = await createCommunityPostFixture(author, community.id, {
      title: `Waiting post ${createRandomString(8)}`,
      markdown: 'Content still waiting.',
    })
    await updateTestCommunityPostReviewState({
      communityId: community.id,
      postId: waiting.id,
      approvedAt: null,
    })
    const waitingStatus = (await writer.get(`/api/v1/posts/${waiting.id}`)).status
    await writer.get(`/api/v1/posts/${postId}`).expect(waitingStatus)
    const pending = await moderator.get(`${feed}/pending`).expect(200)
    expect(pending.body.posts[postId].automod_hold).toEqual({
      rule_id: rule.id,
      rule_text: 'No advertising',
    })

    const stale = await moderator
      .patch(`${feed}/${postId}`)
      .set('Content-Type', 'application/json')
      .send({ status: 'approved', review_version: 'a'.repeat(64) })
      .expect(409)
    expect(stale.body.code).toBe('COMMUNITY_POST_CONTENT_CHANGED')
    await moderator
      .patch(`${feed}/${postId}`)
      .set('Content-Type', 'application/json')
      .send({ status: 'approved', review_version: pending.body.posts[postId].review_version })
      .expect(204)
    expect(await listedIds(outsider, feed)).toContain(postId)
    await outsider.get(`/api/v1/posts/${postId}`).expect(200)
  })
})
