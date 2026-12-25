import { describe, expect, it } from 'vitest'
import {
  createTestUser,
  insertTestCommunity,
  insertTestCommunityMember,
  insertTestModerationReport,
  insertTestPost,
  reviewTestModerationReports,
} from '@voucha/test-helpers'
import { listCommunityPendingModerationReports } from '../community-pending-reports.mts'

/** A community post by a member who does not moderate it, with its moderator and two reporters. */
async function reportedPost() {
  const [moderator, author, first, second] = await Promise.all([
    createTestUser(),
    createTestUser(),
    createTestUser(),
    createTestUser(),
  ])
  const community = await insertTestCommunity({ createdById: moderator.id })
  await insertTestCommunityMember({
    communityId: community.id,
    userId: moderator.id,
    role: 'owner',
  })
  const postId = await insertTestPost({
    createdById: author.id,
    slug: `report-counts-${crypto.randomUUID()}`,
    title: 'Reported post',
    markdown: 'body',
    communityId: community.id,
  })
  const report = (reporterUserId: string, reason: 'spam' | 'proof') =>
    insertTestModerationReport({ reporterUserId, entityType: 'post', entityId: postId, reason })
  return { moderator, communityId: community.id, first, second, report }
}

const reportCounts = async (communityId: string, excludeAuthorUserId?: string) =>
  (await listCommunityPendingModerationReports({ communityId, excludeAuthorUserId })).reports.map(
    listed => [listed.reason, listed.report_count],
  )

describe('community pending report counts', () => {
  it('leaves site-staff proof reports out of what a community moderator sees', async () => {
    const { moderator, communityId, first, second, report } = await reportedPost()
    await report(first.id, 'spam')
    await report(second.id, 'proof')

    expect(await reportCounts(communityId, moderator.id)).toEqual([['spam', 1]])
    expect((await reportCounts(communityId)).map(([, count]) => count)).toEqual([2, 2])
  })

  it('does not count a resolved report toward the pending count', async () => {
    const { communityId, first, second, report } = await reportedPost()
    await report(first.id, 'spam')
    await reviewTestModerationReports([await report(second.id, 'spam')])

    expect(await reportCounts(communityId)).toEqual([['spam', 1]])
  })
})
