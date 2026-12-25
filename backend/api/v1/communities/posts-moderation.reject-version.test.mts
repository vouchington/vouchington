import { randomBytes, randomUUID } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { createRequest } from '@voucha/test-helpers/api/server'
import {
  createTestUser,
  insertTestCommunity,
  insertTestCommunityAgentPrompt,
  insertTestCommunityMember,
  insertTestModerationReport,
  insertTestPendingCommunityPostReview,
  insertTestPost,
  setPostLLMModerationContentSha256,
} from '@voucha/test-helpers'
import { holdTestCommunityPost } from '@voucha/test-helpers/entities/community-automod-effects'
import { getCommunityPostReview } from '@services/communities/publications/get'

async function waitingPost() {
  const [owner, other, author, reporter] = await Promise.all([
    createTestUser(),
    createTestUser(),
    createTestUser(),
    createTestUser(),
  ])
  const community = await insertTestCommunity({ createdById: owner.id })
  await Promise.all([
    insertTestCommunityMember({ communityId: community.id, userId: owner.id, role: 'owner' }),
    insertTestCommunityMember({ communityId: community.id, userId: other.id, role: 'moderator' }),
  ])
  const postId = await insertTestPost({
    createdById: author.id,
    slug: `reject-version-${randomUUID()}`,
    title: `Reject version ${randomUUID()}`,
    markdown: 'A post under community rules.',
    communityId: community.id,
  })
  const shownSha256 = randomBytes(32)
  await setPostLLMModerationContentSha256(postId, shownSha256)
  await insertTestPendingCommunityPostReview({
    communityId: community.id,
    postId,
    submittedById: author.id,
  })
  const rule = await insertTestCommunityAgentPrompt({
    communityId: community.id,
    createdById: owner.id,
  })
  const [first, second] = [createRequest(), createRequest()]
  await Promise.all([first.authenticateAs(owner), second.authenticateAs(other)])
  const path = `/api/v1/communities/${community.slug}`
  const loadVersion = async () =>
    (await first.get(`${path}/posts/pending`).expect(200)).body.posts[postId].review_version
  const reject = (reviewVersion?: string) =>
    first
      .patch(`${path}/posts/${postId}`)
      .send({ status: 'rejected', review_version: reviewVersion })
  /** Another moderator approves what is waiting, then Automod holds the text given. */
  const approveThenHold = async (heldSha256: Buffer) => {
    const { body } = await second.get(`${path}/posts/pending`).expect(200)
    await second
      .patch(`${path}/posts/${postId}`)
      .send({ status: 'approved', review_version: body.posts[postId].review_version })
      .expect(204)
    await setPostLLMModerationContentSha256(postId, heldSha256)
    await expect(
      holdTestCommunityPost({
        communityId: community.id,
        postId,
        contentSha256: heldSha256,
        ruleId: rule.id,
        ruleText: rule.prompt,
      }),
    ).resolves.toBe(true)
  }
  const review = () => getCommunityPostReview(community.id, postId)
  const report = async () => {
    await insertTestModerationReport({
      reporterUserId: reporter.id,
      entityType: 'post',
      entityId: postId,
    })
    return async () =>
      (await first.get(`${path}/reports/pending`).expect(200)).body.reports[0].target_review_version
  }
  return { postId, shownSha256, loadVersion, reject, approveThenHold, review, report }
}

describe('rejecting the version of a waiting post that was shown', () => {
  it('rejects a post that did not change', async () => {
    const post = await waitingPost()

    await post.reject(await post.loadVersion()).expect(204)

    expect(await post.review()).toMatchObject({
      rejected_at: expect.any(Date),
      unpublished_at: null,
    })
  })

  it('requires the version a community moderator was shown', async () => {
    const post = await waitingPost()

    await post.reject().expect(422)

    expect(await post.review()).toMatchObject({ rejected_at: null })
  })

  it('refuses after another moderator approved it and Automod held an edit', async () => {
    const post = await waitingPost()
    const shown = await post.loadVersion()
    await post.approveThenHold(randomBytes(32))

    const refused = await post.reject(shown).expect(409)

    expect(refused.body).toMatchObject({ code: 'COMMUNITY_POST_CONTENT_CHANGED' })
    expect(await post.review()).toMatchObject({ rejected_at: null, unpublished_at: null })
    // Shown the hold, the moderator can still remove the post.
    await post.reject(await post.loadVersion()).expect(204)
    expect(await post.review()).toMatchObject({ unpublished_at: expect.any(Date) })
  })

  it('refuses a hold of the same text the moderator was shown', async () => {
    const post = await waitingPost()
    const shown = await post.loadVersion()
    await setPostLLMModerationContentSha256(post.postId, randomBytes(32))
    await post.approveThenHold(post.shownSha256)

    await post.reject(shown).expect(409)

    expect(await post.review()).toMatchObject({ unpublished_at: null })
  })

  it('gives a report the version to reject its waiting post by', async () => {
    const post = await waitingPost()
    const loadReportVersion = await post.report()
    const shown = await loadReportVersion()
    expect(shown).toBe(await post.loadVersion())
    await post.approveThenHold(randomBytes(32))

    await post.reject(shown).expect(409)

    await post.reject(await loadReportVersion()).expect(204)
    expect(await post.review()).toMatchObject({ unpublished_at: expect.any(Date) })
  })
})
