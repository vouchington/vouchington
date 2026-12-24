import { beforeAll, describe, expect, it } from 'vitest'
import { createRequest } from '@voucha/test-helpers/api/server'
import {
  createTestRetentionWindow,
  createTestUser,
  insertTestCommunity,
  insertTestModerationReport,
  insertTestPost,
  softDeleteUserAt,
  WEB_PROVENANCE,
} from '@voucha/test-helpers'
import {
  resolveTestRetentionReport,
  testModerationRetentionWrite,
} from '@voucha/test-helpers/entities/moderation-retention'
import {
  deleteUserForTest,
  drainUserDeletionForTest,
} from '@voucha/test-helpers/services/users/delete-test-support'
import { deleteExpiredModerationHistory } from '@services/data-retention/cleanup-moderation-delete-history'
import { cleanupSoftDeletedUser } from '@services/data-retention/cleanup-soft-deleted-user'
import { createModerationAppeal } from '@services/moderation-appeals/create'
import { parseCreateModerationAppealInput } from '@services/moderation-appeals/parse'
import type { PrivateUser } from '@services/users/types'

async function expireReport(reportId: string) {
  await resolveTestRetentionReport(reportId, new Date('2024-09-01T00:00:00.000Z'))
  const deleted = await deleteExpiredModerationHistory(
    'reports',
    testModerationRetentionWrite,
    [reportId],
    new Date('2026-10-01T00:00:00.000Z'),
  )
  expect(deleted).toBe(1)
}

async function purgeReporter(_reportId: string, reporter: PrivateUser) {
  await drainUserDeletionForTest(await deleteUserForTest(reporter, reporter))
  const window = createTestRetentionWindow()
  await softDeleteUserAt(reporter.id, window.firstEligibleDate)
  await expect(cleanupSoftDeletedUser(reporter.id, window.upperBoundDate)).resolves.toMatchObject({
    deleted: 1,
  })
}

describe('a warning from a report that was later deleted', () => {
  let admin: PrivateUser
  let moderator: PrivateUser
  let communityId: string

  beforeAll(async () => {
    let owner: PrivateUser
    ;[admin, moderator, owner] = await Promise.all([
      createTestUser({ administrator: true }),
      createTestUser({ extraRoles: ['moderator'] }),
      createTestUser(),
    ])
    communityId = (await insertTestCommunity({ createdById: owner.id })).id
  })

  async function as(user: PrivateUser) {
    const request = createRequest()
    await request.authenticateAs(user)
    return request
  }

  /** Warns the author of an anonymous post through a report, then appeals the warning. */
  async function appealedWarning() {
    const [author, reporter] = await Promise.all([createTestUser(), createTestUser()])
    const postId = await insertTestPost({
      createdById: author.id,
      communityId,
      slug: `warn-deleted-report-${crypto.randomUUID()}`,
      title: 'Reported post',
      markdown: 'Reported content',
      isAnonymous: true,
    })
    const reportId = await insertTestModerationReport({
      reporterUserId: reporter.id,
      entityType: 'post',
      entityId: postId,
      communityId,
    })
    const issued = await (await as(moderator))
      .post('/api/v1/admin/warnings')
      .send({ reportId, communityId, reason: 'Broke a rule' })
      .expect(201)
    const warningId: string = issued.body.warning.id
    const input = parseCreateModerationAppealInput({
      target_type: 'warning',
      target_id: warningId,
      appeal_reason: 'Please review',
    })
    const { appeal } = await createModerationAppeal(author, WEB_PROVENANCE, input)
    return { author, reporter, reportId, warningId, appealId: appeal.id }
  }

  async function staffReads(viewer: PrivateUser, authorId: string, appealId: string) {
    const request = await as(viewer)
    const warnings = await request.get(`/api/v1/admin/warnings?userId=${authorId}`).expect(200)
    const list = await request.get('/api/v1/appeals?limit=100').expect(200)
    const detail = await request.get(`/api/v1/appeals/${appealId}`).expect(200)
    const row = list.body.appeals.find((appeal: { id: string }) => appeal.id === appealId)
    expect(JSON.stringify([warnings.body, row, detail.body])).not.toContain('from_report')
    return { warnings: warnings.body.warnings, row, detail: detail.body.appeal }
  }

  it.each([
    ['report retention', expireReport],
    ["the reporter's account purge", purgeReporter],
  ])('stays administrator-only after %s deletes the report', async (_label, deleteReport) => {
    const { author, reporter, reportId, warningId, appealId } = await appealedWarning()
    await deleteReport(reportId, reporter)

    const asAdmin = await staffReads(admin, author.id, appealId)
    expect(asAdmin.warnings).toMatchObject([
      { id: warningId, user_id: author.id, report_id: null },
    ])
    expect(asAdmin.row.appellant_user_id).toBe(author.id)
    expect(asAdmin.detail.appellant_user_id).toBe(author.id)

    const asModerator = await staffReads(moderator, author.id, appealId)
    expect(asModerator.warnings).toEqual([])
    expect(asModerator.row).toMatchObject({ appellant_user_id: null, appellant: null })
    expect(asModerator.detail).toMatchObject({
      appellant_user_id: null,
      staff_context: { appellant: null },
    })
  })
})
