import { describe, expect, it } from 'vitest'
import type { CopyrightCounterNoticeGuidance } from '@ts-shared/utils/copyright-submission-guidance'
import { createTestUser } from '@voucha/test-helpers'
import { createCopyrightCaseWithAiRunSubjects } from '@voucha/test-helpers/copyright-ai-run-fixtures'
import { appendCopyrightEmailAfterConcurrentLink } from '@voucha/test-helpers/copyright-email-link-race'
import { createCopyrightNoticeForManualAssociation } from '@voucha/test-helpers/copyright-email-manual-association'
import {
  settleCopyrightCaseAiSubjectsForPurge,
  writeLateCopyrightAppealAfterPurgeLock,
  writeLateCopyrightGuidanceAfterPurgeLock,
} from '@voucha/test-helpers/copyright-retention-late-email-lock'
import { createUnparsedCopyrightEmailIntake } from '@voucha/test-helpers/copyright-email-intake-fixtures'
import {
  countTestCopyrightAppealRecommendations,
  countTestCopyrightEmailRecommendations,
  countTestCopyrightFormScreenings,
  countTestCopyrightSubmissionGuidance,
} from '@voucha/test-helpers/data-stores/psql/copyright-agent-results'
import { createSignedInCopyrightForm } from '@voucha/test-helpers/services/copyright-notices/screened-form'
import { testCopyrightFormGuidance } from '@voucha/test-helpers/services/copyright-notices/form-guidance'
import { useCopyrightEvidenceBucket } from '@voucha/test-helpers/services/copyright-notices/retention-evidence-bucket'
import {
  publishCopyrightCasePurgeCoverage,
  useCopyrightCasePurgePageSize,
} from '@voucha/test-helpers/services/copyright-notices/retention-case-purge-fixture'
import { sendAllCopyrightDeliveries } from '@voucha/test-helpers/services/copyright-notices/retention-deliveries'
import { appendCopyrightSubmissionAssessment } from './compliance.mts'
import {
  claimCopyrightFormScreening,
  completeCopyrightFormScreening,
} from './form-screening-executions.mts'
import { purgeCopyrightCase } from './retention-case-purge-page.mts'

const PURGE_NOW = new Date('2100-01-01T12:00:00.000Z')

describe('retention fences for agent results', () => {
  useCopyrightEvidenceBucket()
  const setPageSize = useCopyrightCasePurgePageSize()

  it.each([false, true])('rechecks a newly discovered email link with purged=%s', async purged => {
    await setPageSize(100)
    const noticeId = await createCopyrightNoticeForManualAssociation(false)
    const intake = await createUnparsedCopyrightEmailIntake()
    const run = appendCopyrightEmailAfterConcurrentLink(
      {
        intakeId: intake.id,
        inputSha256: Buffer.alloc(32, 7),
        promptVersion: 'test-link-race-v1',
        model: 'test-model',
        structuredOutput: { summary: 'Output produced before the thread was discovered.' },
      },
      noticeId,
      purged,
    )
    await expect(run).resolves.toBe(!purged)
    expect(await countTestCopyrightEmailRecommendations(noticeId)).toBe(purged ? 0 : 1)
  })

  it('suppresses an in-flight form screening after its case is purged', async () => {
    await setPageSize(100)
    const moderator = await createTestUser({ extraRoles: ['moderator'] })
    const notice = await createSignedInCopyrightForm()
    const attempt = await claimCopyrightFormScreening(notice.intake.id)
    expect(attempt).not.toBeNull()
    if (!attempt) throw new Error('Expected owned pending screening claim')
    await appendCopyrightSubmissionAssessment({
      submissionId: notice.intake.copyright_notice_submission_id,
      assessedAt: new Date(),
      currentUser: moderator,
      substantiallyCompliant: true,
    })
    await sendAllCopyrightDeliveries(notice.intake.copyright_notice_id)
    await publishCopyrightCasePurgeCoverage(notice.intake.copyright_notice_id)
    await expect(purgeCopyrightCase(notice.intake.copyright_notice_id, PURGE_NOW)).resolves.toBe(
      true,
    )

    await expect(
      completeCopyrightFormScreening(attempt, {
        intakeId: notice.intake.id,
        inputSha256: Buffer.alloc(32, 9),
        promptVersion: 'test-erased-form-v1',
        model: 'test-model',
        recommendation: 'not_obviously_invalid',
        rationale: 'Late result containing private claimant information.',
        guidance: testCopyrightFormGuidance,
      }),
    ).resolves.toBeNull()
    expect(await countTestCopyrightFormScreenings(notice.intake.copyright_notice_id)).toBe(0)
  })

  it('waits on the case lock and suppresses appeal recommendation publication after purge', async () => {
    await setPageSize(100)
    const subject = await createCopyrightCaseWithAiRunSubjects()
    await settleCopyrightCaseAiSubjectsForPurge(subject)
    await expect(
      writeLateCopyrightAppealAfterPurgeLock(subject.noticeId, {
        submissionId: subject.appealSubmissionId,
        inputSha256: Buffer.alloc(32, 11),
        promptVersion: 'test-appeal-lock-v1',
        model: 'test-model',
        recommendation: 'confirm',
        rationale: 'Late appeal recommendation after case purge.',
      }),
    ).resolves.toBe(false)
    expect(await countTestCopyrightAppealRecommendations(subject.appealSubmissionId)).toBe(0)
  })

  it('waits on the case lock and suppresses submission guidance publication after purge', async () => {
    await setPageSize(100)
    const subject = await createCopyrightCaseWithAiRunSubjects()
    await settleCopyrightCaseAiSubjectsForPurge(subject)
    const guidance: CopyrightCounterNoticeGuidance = {
      summary: 'Late counter-notice guidance after case purge.',
      elements: [
        { element: 'signature', status: 'present', gap: null },
        { element: 'material_identification', status: 'present', gap: null },
        { element: 'has_good_faith_statement', status: 'present', gap: null },
        { element: 'contact_and_jurisdiction_consent', status: 'present', gap: null },
      ],
      risk_notes: [],
    }
    await expect(
      writeLateCopyrightGuidanceAfterPurgeLock(subject.noticeId, {
        submissionId: subject.counterNoticeSubmissionId,
        inputSha256: Buffer.alloc(32, 13),
        promptVersion: 'test-guidance-lock-v1',
        model: 'test-model',
        guidance,
      }),
    ).resolves.toBe(false)
    expect(await countTestCopyrightSubmissionGuidance(subject.counterNoticeSubmissionId)).toBe(0)
  })
})
