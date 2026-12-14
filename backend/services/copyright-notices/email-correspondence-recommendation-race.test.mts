import { createTestUser } from '@voucha/test-helpers'
import { linkCopyrightEmailIntakeToNotice } from '@voucha/test-helpers/copyright-email-intake-link'
import { afterPostgresTransactionQueryForTest } from '@voucha/test-helpers/injected-postgres-transactions'
import { withTestOwnedPostgresWait } from '@voucha/test-helpers/postgres-client-lock-observer'
import { getTestPostgresBackendProcessId } from '@voucha/test-helpers/postgres-lock-wait'
import { createRetentionMinimalCase } from '@voucha/test-helpers/services/copyright-notices/retention-minimal-case'
import { createRetentionParsedEmail } from '@voucha/test-helpers/services/copyright-notices/retention-parsed-email'
import { describe, expect, it, onTestFinished } from 'vitest'
import { rejectCopyrightEmailCorrespondence } from './email-correspondence-rejection.mts'
import { appendCopyrightEmailIntakeRecommendation } from './email-recommendations.mts'

describe('copyright correspondence review and recommendations', () => {
  it('lets staff finish a rejection while the recommendation waits on the case', async () => {
    const moderator = await createTestUser({ extraRoles: ['moderator'] })
    const notice = await createRetentionMinimalCase()
    const intake = await createRetentionParsedEmail('recommendation-during-rejection', {
      reply: true,
    })
    await linkCopyrightEmailIntakeToNotice({
      intakeId: intake.id,
      noticeId: notice.noticeId,
      linkKind: 'thread',
    })
    const caseAndIntakeLocked = Promise.withResolvers<number>()
    const releaseRejection = Promise.withResolvers<void>()
    const restore = afterPostgresTransactionQueryForTest(
      '/* rejectCopyrightEmailCorrespondence:lock */',
      values => values.includes(intake.id),
      async query => {
        caseAndIntakeLocked.resolve(await getTestPostgresBackendProcessId(query))
        await releaseRejection.promise
      },
    )
    onTestFinished(restore)
    const rejection = rejectCopyrightEmailCorrespondence({
      currentUser: moderator,
      intakeId: intake.id,
      kind: 'supplement',
      rationale: 'This message does not supplement the filing.',
      recommendationId: null,
      manualFallbackReason: 'The recommendation has not completed.',
    })
    void rejection.catch(caseAndIntakeLocked.reject)
    try {
      const holderProcessId = await caseAndIntakeLocked.promise
      const saved = await withTestOwnedPostgresWait(
        {
          holderProcessId,
          pool: 'write',
          lock: { kind: 'transaction' },
          queryMarker: '/* appendCopyrightEmailIntakeRecommendation:lockNotice */',
          releaseHolder: async () => releaseRejection.resolve(),
        },
        async waitForLock => {
          const recommendation = appendCopyrightEmailIntakeRecommendation({
            intakeId: intake.id,
            inputSha256: Buffer.alloc(32, 31),
            promptVersion: 'race-test',
            model: 'test-model',
            structuredOutput: { classification: 'supplement' },
          })
          await waitForLock(recommendation)
          releaseRejection.resolve()
          return recommendation
        },
      )
      expect(saved).toBe(false)
    } finally {
      releaseRejection.resolve()
      await Promise.allSettled([rejection])
      restore()
    }
    await expect(rejection).resolves.toEqual({ noticeId: notice.noticeId, isDuplicate: false })
  })
})
