import { describe, it, expect } from 'vitest'
import { createRequest } from '@voucha/test-helpers/api/server'
import {
  createTestUser,
  insertTestPost,
  insertTestModerationReport,
  insertTestCommunity,
  insertTestCommunityMember,
  insertTestPendingCommunityPostReview,
} from '@voucha/test-helpers'
import { insertReportJudgement } from '@services/moderation-reports/judgements'
import { validateResponseContract } from '@voucha/test-helpers/api-fixtures/contract-schema'
import { backendResponseContracts } from '@voucha/test-helpers/api-fixtures/response-contracts'
import { insertTestUrl, insertTestUrlDirect } from '@voucha/test-helpers/entities/urls'
import type { PrivateUser } from '@services/users/types'
import crypto from 'node:crypto'

describe('GET /api/v1/communities/:idOrSlug/moderation-queue — link destination', () => {
  it('gives moderators alone the destination of a waiting link post, as the pending list does', async () => {
    const [owner, member, author, reporter, staff] = await Promise.all([
      createTestUser(),
      createTestUser(),
      createTestUser(),
      createTestUser(),
      createTestUser({ administrator: true }),
    ])
    const community = await insertTestCommunity({ createdById: owner.id })
    await Promise.all([
      insertTestCommunityMember({ communityId: community.id, userId: owner.id, role: 'owner' }),
      insertTestCommunityMember({ communityId: community.id, userId: member.id }),
    ])
    // The submitted link has a different canonical link, which is not the destination shown.
    const host = `queue-link-${crypto.randomUUID()}.example.com`
    const canonical = await insertTestUrlDirect(null, `https://${host}/canonical`)
    const destination = `https://${host}/submitted`
    const urlId = await insertTestUrl({
      url: destination,
      hostnameId: canonical!.hostname.id,
      canonicalUrlId: canonical!.id,
    })
    const insertWaitingPost = async (link?: { postType: 'link'; urlId: string }) => {
      const postId = await insertTestPost({
        createdById: author.id,
        slug: `mod-queue-link-${crypto.randomUUID()}`,
        title: `Mod Queue Link ${crypto.randomUUID()}`,
        markdown: 'body',
        communityId: community.id,
        ...link,
      })
      await insertTestPendingCommunityPostReview({ communityId: community.id, postId })
      return postId
    }
    const linkPostId = await insertWaitingPost({ postType: 'link', urlId })
    const textPostId = await insertWaitingPost()
    const reportId = await insertTestModerationReport({
      reporterUserId: reporter.id,
      entityType: 'post',
      entityId: linkPostId,
      reason: 'spam',
    })
    await insertReportJudgement({
      entityType: 'post',
      entityId: linkPostId,
      triggeringReportId: reportId,
      rerunById: null,
      recommendedAction: 'warn',
      publicResponse: 'Staff judgement.',
      internalResponse: 'Staff judgement from the reporter note.',
      model: 'test-model',
    })
    const readAs = async (user: PrivateUser, path: string) => {
      const request = createRequest()
      await request.authenticateAs(user)
      return (await request.get(`/api/v1/communities/${community.slug}/${path}`).expect(200)).body
    }

    const [queue, pending, memberQueue, staffQueue] = await Promise.all([
      readAs(owner, 'moderation-queue'),
      readAs(owner, 'posts/pending'),
      readAs(member, 'moderation-queue'),
      readAs(staff, 'moderation-queue'),
    ])
    const { schema } =
      backendResponseContracts['GET:/api/v1/communities/:communitySlug/moderation-queue']!
    for (const response of [queue, memberQueue, staffQueue]) {
      expect(validateResponseContract(schema, response)).toEqual([])
    }

    const linkUrls = Object.fromEntries(
      (queue.entries as Array<{ id: string; link_url: string | null }>).map(entry => [
        entry.id,
        entry.link_url,
      ]),
    )
    expect(linkUrls).toEqual({ [linkPostId]: destination, [textPostId]: null, [reportId]: null })
    expect(queue.entries).toContainEqual(
      expect.objectContaining({
        id: linkPostId,
        target_path: expect.stringMatching(/^\/link\/mod-queue-link-/),
      }),
    )
    expect(pending.post_link_embeds[linkPostId].source_url).toBe(destination)
    expect(memberQueue.entries).toEqual([expect.objectContaining({ id: reportId, link_url: null })])
    expect(JSON.stringify(memberQueue)).not.toContain(destination)
  })
})
