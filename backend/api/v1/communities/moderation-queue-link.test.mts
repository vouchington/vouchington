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
    const commentId = await insertTestPost({
      createdById: author.id,
      slug: `mod-queue-link-comment-${crypto.randomUUID()}`,
      title: '',
      markdown: 'A comment under the link post',
      postType: 'comment',
      rootId: linkPostId,
      parentId: linkPostId,
      communityId: community.id,
    })
    const insertJudgedReport = async (entityId: string) => {
      const triggeringReportId = await insertTestModerationReport({
        reporterUserId: reporter.id,
        entityType: 'post',
        entityId,
        reason: 'spam',
      })
      await insertReportJudgement({
        entityType: 'post',
        entityId,
        triggeringReportId,
        rerunById: null,
        recommendedAction: 'warn',
        publicResponse: 'Staff judgement.',
        internalResponse: 'Staff judgement from the reporter note.',
        model: 'test-model',
      })
      return triggeringReportId
    }
    const reportId = await insertJudgedReport(linkPostId)
    const commentReportId = await insertJudgedReport(commentId)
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
    expect(linkUrls).toEqual({
      [linkPostId]: destination,
      [textPostId]: null,
      [reportId]: null,
      [commentReportId]: null,
    })
    const targetPaths = Object.fromEntries(
      (queue.entries as Array<{ id: string; target_path: string }>).map(entry => [
        entry.id,
        entry.target_path,
      ]),
    )
    const linkPostPath = targetPaths[linkPostId]
    expect(linkPostPath).toMatch(/^\/link\/mod-queue-link-/)
    expect(targetPaths).toMatchObject({
      [reportId]: linkPostPath,
      [commentReportId]: `${linkPostPath}/comment/${commentId}`,
    })
    expect(pending.post_link_embeds[linkPostId].source_url).toBe(destination)
    expect(memberQueue.entries).toHaveLength(2)
    expect(memberQueue.entries).toEqual(
      expect.arrayContaining(
        [reportId, commentReportId].map(id => expect.objectContaining({ id, link_url: null })),
      ),
    )
    expect(JSON.stringify(memberQueue)).not.toContain(destination)
  })
})
