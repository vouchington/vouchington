import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { acquireReportPaginationTestLock } from '@voucha/test-helpers/report-pagination-lock'
import { getMinUuidv7ForDate } from '@vouchington/uuid-v7'
import {
  createTestRssFeedItemWithUrl,
  createTestUser,
  createTestUserWithId,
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
import { assertMutableSortCursorIsCurrent } from '../cursor-sort-keys.mts'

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
    const commentId = await insertTestPost({
      createdById: otherUser.id,
      slug: `list-mixed-target-comment-${crypto.randomUUID().slice(0, 8)}`,
      title: `List Mixed Target Comment ${crypto.randomUUID().slice(0, 8)}`,
      markdown: 'comment body',
      postType: 'comment',
      rootId: postId,
      parentId: postId,
    })
    const hostnameId = await insertTestUrlHostname({
      hostname: `mixed-target-${crypto.randomUUID().slice(0, 8)}.example.test`,
    })
    const rssFeed = await insertTestRssFeedDirect({})
    const rssItem = await createTestRssFeedItemWithUrl(rssFeed.id)

    // Pin timestamps tightly and fence the read with beforeCursor so unrelated shared-DB rows stay out.
    const baseMs = Date.UTC(2650, 0, 1)
    const addReport = (
      reporterUserId: string,
      entityType: 'post' | 'comment' | 'user' | 'url_hostname' | 'rss_feed_item',
      entityId: string,
      offsetMs: number,
    ) =>
      insertTestModerationReport({
        reporterUserId,
        entityType,
        entityId,
        createdAt: new Date(baseMs + offsetMs),
      })
    const [
      postPendingId,
      ,
      postReviewedId,
      commentReportId,
      ,
      userMemberId,
      userSystemId,
      hostnameReportId,
      ,
      rssReportId,
    ] = await Promise.all([
      addReport(reporter1.id, 'post', postId, 1000),
      addReport(reporter2.id, 'post', postId, 1100),
      addReport(reporter3.id, 'post', postId, 1200),
      addReport(reporter1.id, 'comment', commentId, 1500),
      addReport(reporter2.id, 'comment', commentId, 1600),
      addReport(reporter1.id, 'user', reportedUser.id, 2000),
      insertTestSystemModerationReport(
        'user',
        reportedUser.id,
        'System ban evasion flag',
        new Date(baseMs + 2100),
      ),
      addReport(reporter1.id, 'url_hostname', hostnameId, 3000),
      addReport(reporter2.id, 'url_hostname', hostnameId, 3100),
      addReport(reporter1.id, 'rss_feed_item', rssItem.id, 4000),
      addReport(reporter2.id, 'rss_feed_item', rssItem.id, 4100),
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
      entity_type: 'post',
      report_count: 2,
      cursor_severity_rank: 0,
    })
    expect(byId(staffPending.reports, commentReportId)).toMatchObject({
      entity_type: 'comment',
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
    expect(byId(memberPending.reports, commentReportId)).toMatchObject({
      entity_type: 'comment',
      report_count: 2,
    })
    expect(byId(memberPending.reports, hostnameReportId)).toMatchObject({ report_count: 2 })
    expect(byId(memberPending.reports, rssReportId)).toMatchObject({ report_count: 2 })

    expect(byId(staffReviewed.reports, postReviewedId)).toMatchObject({
      report_count: 1,
      status: 'reviewed',
    })

    await expect(
      assertMutableSortCursorIsCurrent(
        { id: hostnameReportId, reportCount: 2, severityRank: 4 },
        'severity',
        'pending',
      ),
    ).resolves.toBeUndefined()
    await expect(
      assertMutableSortCursorIsCurrent(
        { id: userMemberId, reportCount: 1 },
        'most_reported',
        'pending',
        {
          excludeSystemGenerated: true,
        },
      ),
    ).resolves.toBeUndefined()
    await expect(
      assertMutableSortCursorIsCurrent(
        { id: commentReportId, reportCount: 2 },
        'most_reported',
        'pending',
      ),
    ).resolves.toBeUndefined()
  })

  it('scopes counts to the active target FK column when synthetic rows share a UUID across tables', async () => {
    // Independent UUIDv7 PKs generated in posts/users/url_hostnames/rss_feed_item_guids do not coincide in practice;
    // this guards the per-column matching behavior shared by listModerationReports and cursor validation.
    const reporter = await createTestUser()
    const sharedId = await insertTestPost({
      createdById: otherUser.id,
      slug: `shared-uuid-post-${crypto.randomUUID().slice(0, 8)}`,
      title: `Shared UUID Post ${crypto.randomUUID().slice(0, 8)}`,
      markdown: 'body',
    })
    await createTestUserWithId(sharedId, `shared-uuid-u-${crypto.randomUUID().slice(0, 8)}`)

    const baseMs = Date.UTC(2651, 0, 1)
    const [postReportId, userReportId] = await Promise.all([
      insertTestModerationReport({
        reporterUserId: reporter.id,
        entityType: 'post',
        entityId: sharedId,
        createdAt: new Date(baseMs + 1000),
      }),
      insertTestModerationReport({
        reporterUserId: reporter.id,
        entityType: 'user',
        entityId: sharedId,
        createdAt: new Date(baseMs + 2000),
      }),
    ])
    const upperCursor = { id: getMinUuidv7ForDate(new Date(baseMs + 10_000)) }
    const { reports } = await listModerationReports({
      limit: 100,
      status: 'pending',
      sort: 'created_at_desc',
      beforeCursor: upperCursor,
    })

    expect(reports.find(row => row.id === postReportId)).toMatchObject({ report_count: 1 })
    expect(reports.find(row => row.id === userReportId)).toMatchObject({ report_count: 1 })
    await expect(
      assertMutableSortCursorIsCurrent(
        { id: postReportId, reportCount: 1 },
        'most_reported',
        'pending',
      ),
    ).resolves.toBeUndefined()
    await expect(
      assertMutableSortCursorIsCurrent(
        { id: postReportId, reportCount: 2 },
        'most_reported',
        'pending',
      ),
    ).rejects.toMatchObject({ status: 422 })
  })
})
