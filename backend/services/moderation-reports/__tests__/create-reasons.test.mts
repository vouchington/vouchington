import { describe, expect, it } from 'vitest'
import {
  createTestMembership,
  createTestUser,
  insertTestPost,
  insertTestVerifiedIdentity,
  setUserVerificationFields,
  WEB_PROVENANCE,
} from '@voucha/test-helpers'
import { createModerationReport } from '../create.mts'
import { MODERATION_REPORT_REASONS } from '../config.mts'
import { parseCreateModerationReportInput } from '../parse.mts'

describe('createModerationReport report reasons', () => {
  it('creates post reports for reasons open to all members', async () => {
    const postAuthor = await createTestUser()

    for (const reason of MODERATION_REPORT_REASONS.filter(candidate => candidate !== 'proof')) {
      const reasonPostId = await insertTestPost({
        createdById: postAuthor.id,
        slug: `report-reason-${reason}-${crypto.randomUUID().slice(0, 8)}`,
        title: `Report Reason ${reason} ${crypto.randomUUID().slice(0, 8)}`,
        markdown: 'Test body',
      })
      const reasonReporter = await createTestUser()
      const { report } = await createModerationReport(
        reasonReporter.id,
        WEB_PROVENANCE,
        parseCreateModerationReportInput({
          entityType: 'post',
          entityId: reasonPostId,
          reason,
          note: null,
        }),
      )

      expect(report.reason).toBe(reason)
    }
  })

  it.each([
    { verified: false, paid: false },
    { verified: true, paid: false },
    { verified: false, paid: true },
    { verified: true, paid: true },
  ])(
    'gates proof flags for a member with verified=$verified and paid=$paid',
    async ({ verified, paid }) => {
      const [author, reporter] = await Promise.all([createTestUser(), createTestUser()])
      const postId = await insertTestPost({
        createdById: author.id,
        slug: `proof-report-${crypto.randomUUID()}`,
        title: 'Post with a proof flag',
        markdown: 'Test body',
      })
      if (verified) {
        const nonce = crypto.randomUUID()
        await insertTestVerifiedIdentity(
          reporter.id,
          nonce.replaceAll('-', '').padEnd(64, '0'),
          `vs_${nonce}`,
        )
        await setUserVerificationFields(reporter.id, {
          verificationStatus: 'verified',
          verifiedBadgeVisible: false,
        })
      }
      if (paid) await createTestMembership({ user_id: reporter.id, plan: 'plus' })

      const report = createModerationReport(reporter.id, WEB_PROVENANCE, {
        entityType: 'post',
        entityId: postId,
        reason: 'proof',
        note: null,
      })
      const outcome = await report
        .then(result => ({ reason: result.report.reason, status: result.report.status }))
        .catch((err: unknown) => err)
      expect(outcome).toMatchObject(
        verified && paid ? { reason: 'proof', status: 'pending' } : { status: 403 },
      )
    },
  )
})
