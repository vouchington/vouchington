import { describe, expect, it } from 'vitest'
import {
  createTestUser,
  insertTestCommunity,
  insertTestModerationReport,
  insertTestPost,
  reviewTestModerationReports,
} from '@voucha/test-helpers'
import { searchCommunityModerationQueue } from '../moderation-queue.mts'

async function reportedPost() {
  const [author, first, second, third] = await Promise.all([
    createTestUser(),
    createTestUser(),
    createTestUser(),
    createTestUser(),
  ])
  const community = await insertTestCommunity({ createdById: author.id })
  const postId = await insertTestPost({
    createdById: author.id,
    slug: `queue-report-counts-${crypto.randomUUID()}`,
    title: 'Reported post',
    markdown: 'body',
    communityId: community.id,
  })
  const report = (reporterUserId: string, reason: 'spam' | 'proof') =>
    insertTestModerationReport({ reporterUserId, entityType: 'post', entityId: postId, reason })
  return { communityId: community.id, first, second, third, report }
}

const queueReportCounts = async (communityId: string, status?: 'reviewed') =>
  (await searchCommunityModerationQueue(communityId, { limit: 10, status })).entries.map(
    entry => entry.report_count,
  )

describe('community moderation queue report counts', () => {
  it('counts each reporter of a post once', async () => {
    const { communityId, first, second, report } = await reportedPost()
    // One reporter can hold a pending proof report beside an ordinary one.
    await report(first.id, 'spam')
    await report(first.id, 'proof')
    await report(second.id, 'spam')

    expect(await queueReportCounts(communityId)).toEqual([2, 2, 2])
  })

  it('does not count a resolved report toward the pending count', async () => {
    const { communityId, first, second, report } = await reportedPost()
    await report(first.id, 'spam')
    await reviewTestModerationReports([await report(second.id, 'spam')])

    expect(await queueReportCounts(communityId)).toEqual([1])
  })

  it('counts the reports of the requested resolved status', async () => {
    const { communityId, first, second, third, report } = await reportedPost()
    await reviewTestModerationReports([
      await report(first.id, 'spam'),
      await report(second.id, 'spam'),
    ])
    await report(third.id, 'spam')

    expect(await queueReportCounts(communityId, 'reviewed')).toEqual([2, 2])
  })
})
