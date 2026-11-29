import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { acquireReportPaginationTestLock } from '@voucha/test-helpers/report-pagination-lock'
import { getMinUuidv7ForDate } from '@vouchington/uuid-v7'
import {
  createTestRssFeedItemWithUrl,
  createTestUser,
  insertTestModerationReport,
  insertTestPost,
  insertTestReportJudgement,
  insertTestRssFeedDirect,
  insertTestSystemModerationReport,
  insertTestUrlHostname,
  reviewTestModerationReports,
} from '@voucha/test-helpers'
import type { PrivateUser } from '@services/users/types'
import { listModerationReports } from '../get.mts'
import { listRedactedModerationReports } from '../redaction.mts'

describe('listModerationReports target enrichment across all target types', () => {
  let releaseLock: () => Promise<void>
  let otherUser: PrivateUser

  beforeAll(async () => {
    const lock = await acquireReportPaginationTestLock()
    releaseLock = () => lock.release()
    otherUser = await createTestUser()
  })
  afterAll(() => releaseLock())

  it('computes per-target counts, status scoping, system exclusion, and latest judgement across all target types', async () => {
    const [reportedUser, reporter1, reporter2, reporter3] = await Promise.all([
      createTestUser(),
      createTestUser(),
      createTestUser(),
      createTestUser(),
    ])
    const postId = await insertTestPost({
      createdById: otherUser.id,
      slug: `list-mixed-target-post-${crypto.randomUUID().slice(0, 8)}`,
      title: `List Mixed Target Post ${crypto.randomUUID().slice(0, 8)}`,
      markdown: 'body',
    })
    const hostnameId = await insertTestUrlHostname({
      hostname: `mixed-target-${crypto.randomUUID().slice(0, 8)}.example.test`,
    })
    const rssFeed = await insertTestRssFeedDirect({})
    const rssItem = await createTestRssFeedItemWithUrl(rssFeed.id)

    // Pin timestamps tightly and fence the read with beforeCursor so unrelated shared-DB rows stay out.
    const baseMs = Date.UTC(2650, 0, 1)
    const [
      postPendingId,
      ,
      postReviewedId,
      userMemberId,
      userSystemId,
      hostnameReportId,
      ,
      rssReportId,
    ] = await Promise.all([
      insertTestModerationReport({
        reporterUserId: reporter1.id,
        entityType: 'post',
        entityId: postId,
        createdAt: new Date(baseMs + 1000),
      }),
      insertTestModerationReport({
        reporterUserId: reporter2.id,
        entityType: 'post',
        entityId: postId,
        createdAt: new Date(baseMs + 1100),
      }),
      insertTestModerationReport({
        reporterUserId: reporter3.id,
        entityType: 'post',
        entityId: postId,
        createdAt: new Date(baseMs + 1200),
      }),
      insertTestModerationReport({
        reporterUserId: reporter1.id,
        entityType: 'user',
        entityId: reportedUser.id,
        createdAt: new Date(baseMs + 2000),
      }),
      insertTestSystemModerationReport(
        'user',
        reportedUser.id,
        'System ban evasion flag',
        new Date(baseMs + 2100),
      ),
      insertTestModerationReport({
        reporterUserId: reporter1.id,
        entityType: 'url_hostname',
        entityId: hostnameId,
        createdAt: new Date(baseMs + 3000),
      }),
      insertTestModerationReport({
        reporterUserId: reporter2.id,
        entityType: 'url_hostname',
        entityId: hostnameId,
        createdAt: new Date(baseMs + 3100),
      }),
      insertTestModerationReport({
        reporterUserId: reporter1.id,
        entityType: 'rss_feed_item',
        entityId: rssItem.id,
        createdAt: new Date(baseMs + 4000),
      }),
      insertTestModerationReport({
        reporterUserId: reporter2.id,
        entityType: 'rss_feed_item',
        entityId: rssItem.id,
        createdAt: new Date(baseMs + 4100),
      }),
    ])

    await reviewTestModerationReports([postReviewedId])
    await insertTestReportJudgement({
      entityType: 'url_hostname',
      entityId: hostnameId,
      triggeringReportId: hostnameReportId,
      recommendedAction: 'warn',
    })
    await insertTestReportJudgement({
      entityType: 'url_hostname',
      entityId: hostnameId,
      triggeringReportId: hostnameReportId,
      recommendedAction: 'escalate',
    })
    await insertTestReportJudgement({
      entityType: 'rss_feed_item',
      entityId: rssItem.id,
      triggeringReportId: rssReportId,
      recommendedAction: 'remove',
    })

    const upperCursor = { id: getMinUuidv7ForDate(new Date(baseMs + 10_000)) }
    const [staffPending, memberPending, staffReviewed] = await Promise.all([
      listModerationReports({
        limit: 100,
        status: 'pending',
        sort: 'created_at_desc',
        beforeCursor: upperCursor,
      }),
      listRedactedModerationReports({
        limit: 100,
        status: 'pending',
        sort: 'created_at_desc',
        beforeCursor: upperCursor,
      }),
      listModerationReports({
        limit: 100,
        status: 'reviewed',
        sort: 'created_at_desc',
        beforeCursor: upperCursor,
      }),
    ])

    const byId = <T extends { id: string }>(rows: T[], id: string) =>
      rows.find(row => row.id === id)

    expect(byId(staffPending.reports, postPendingId)).toMatchObject({
      report_count: 2,
      cursor_severity_rank: 0,
    })
    expect(byId(staffPending.reports, userMemberId)).toMatchObject({
      report_count: 2,
      cursor_severity_rank: 0,
    })
    expect(byId(staffPending.reports, userSystemId)).toMatchObject({
      report_count: 2,
      is_system_generated: true,
    })
    expect(byId(staffPending.reports, hostnameReportId)).toMatchObject({
      report_count: 2,
      cursor_severity_rank: 4,
    })
    expect(byId(staffPending.reports, rssReportId)).toMatchObject({
      report_count: 2,
      cursor_severity_rank: 3,
    })

    expect(byId(memberPending.reports, userSystemId)).toBeUndefined()
    expect(byId(memberPending.reports, userMemberId)).toMatchObject({ report_count: 1 })
    expect(byId(memberPending.reports, postPendingId)).toMatchObject({ report_count: 2 })
    expect(byId(memberPending.reports, hostnameReportId)).toMatchObject({ report_count: 2 })
    expect(byId(memberPending.reports, rssReportId)).toMatchObject({ report_count: 2 })

    expect(byId(staffReviewed.reports, postReviewedId)).toMatchObject({
      report_count: 1,
      status: 'reviewed',
    })
  })
})
