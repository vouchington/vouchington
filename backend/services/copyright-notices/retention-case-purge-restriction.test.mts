import { describe, expect, it } from 'vitest'
import { interceptCopyrightImpositionForTest } from '@voucha/test-helpers/copyright-imposition-intercept'
import { createTestEuParticipantComplaint } from '@voucha/test-helpers/copyright-eu-participant-cases'
import {
  createTestTerritorialRestrictionScene,
  readTestTerritorialDecisions,
} from '@voucha/test-helpers/copyright-territorial-restriction-fixtures'
import { afterPostgresTransactionQueryForTest } from '@voucha/test-helpers/injected-postgres-transactions'
import { withTestOwnedPostgresWait } from '@voucha/test-helpers/postgres-client-lock-observer'
import { getTestPostgresBackendProcessId } from '@voucha/test-helpers/postgres-lock-wait'
import { getCopyrightNoticePrivateAggregate } from '@voucha/test-helpers/services/copyright-notices/private-aggregate'
import { runIsolatedCopyrightCasePurgePage } from '@voucha/test-helpers/services/copyright-notices/retention-case-purge-isolation'
import { readTestOwnedCopyrightSweepIds } from '@voucha/test-helpers/services/copyright-notices/sweep-ids'
import { recordEuCopyrightStatementOfReasons } from './eu-reasons.mts'
import { getEuParticipantNoticeDetail } from './read-models-territorial.mts'
import { acceptCopyrightNoticeAndImposeRestriction } from './restrictions.mts'
import { searchPendingCopyrightEnforcementAssessmentIds } from './enforcement-pending.mts'

describe('copyright case purge during restriction enforcement', () => {
  it('cuts the redress pointer while an in-flight restriction rejects its retired assessment', async () => {
    const { claimant, noticeId, staff, targets } =
      await createTestTerritorialRestrictionScene('eu_dsa')
    const interruption = new Error('Pause enforcement after committing its authorization')
    interceptCopyrightImpositionForTest(noticeId, () => Promise.reject(interruption))
    await expect(
      recordEuCopyrightStatementOfReasons(staff, noticeId, {
        text: 'The image matches the protected work.',
        publicExplanation: 'The listed image reproduces the protected work.',
        outcome: 'restrict',
        targets,
      }),
    ).rejects.toBe(interruption)
    const [{ copyright_notice_submission_assessment_identity_id: assessmentId } = {}] =
      await readTestTerritorialDecisions(noticeId)
    const aggregate = await getCopyrightNoticePrivateAggregate(noticeId)
    const targetId = aggregate?.targets[0]?.id
    if (!assessmentId || !targetId) throw new Error('Missing authorization for the restriction')
    const { request } = await createTestEuParticipantComplaint({
      noticeId,
      actor: claimant,
      staff,
      explanation: 'Please review the decision.',
      rationale: 'The evidence supports the decision.',
    })
    const readComplaint = async () =>
      (await getEuParticipantNoticeDetail(noticeId, claimant, 'claimant', null))?.eu?.complaint
    expect(await readComplaint()).toMatchObject({ decision: { staff_disposition: 'maintain' } })

    const purgeNow = new Date('2100-01-01T12:00:00.000Z')
    const erased = await runIsolatedCopyrightCasePurgePage(
      {
        noticeId,
        phase: 'evidence',
        phaseIndex: 2,
        afterId: null,
        legalClockAt: null,
        proofVersion: null,
      },
      purgeNow,
    )
    const predecessors = await runIsolatedCopyrightCasePurgePage(erased.data, purgeNow)
    // Capture the owed assessment before phase 1 clears it, as the enforcement worker can.
    await expect(
      readTestOwnedCopyrightSweepIds(searchPendingCopyrightEnforcementAssessmentIds, assessmentId),
    ).resolves.toEqual([assessmentId])
    const submissions = await runIsolatedCopyrightCasePurgePage(predecessors.data, purgeNow)
    expect(submissions.data).toMatchObject({ phase: 'pointers', phaseIndex: 2 })

    const restrictionReady = Promise.withResolvers<number>()
    const resumeRestriction = Promise.withResolvers<void>()
    const restore = afterPostgresTransactionQueryForTest(
      '/* lockCopyrightActionGenerationForWrite */',
      values => values.includes(noticeId),
      async transaction => {
        restrictionReady.resolve(await getTestPostgresBackendProcessId(transaction))
        await resumeRestriction.promise
      },
    )
    const restriction = Promise.allSettled([
      acceptCopyrightNoticeAndImposeRestriction({
        noticeId,
        targetId,
        assessmentId,
        imposedAt: new Date(),
        imposedById: staff.id,
      }),
    ])
    void restriction.then(([outcome]) => {
      restrictionReady.reject(
        new Error('Restriction finished before the purge could overlap it', {
          cause: outcome?.status === 'rejected' ? outcome.reason : undefined,
        }),
      )
    })
    try {
      const page = await withTestOwnedPostgresWait(
        {
          holderProcessId: await restrictionReady.promise,
          pool: 'write',
          lock: { kind: 'transaction' },
          queryMarker: 'cutCopyrightCaseRedressPointers',
          releaseHolder: async () => {
            resumeRestriction.resolve()
          },
        },
        async waitForPurge => {
          const purge = runIsolatedCopyrightCasePurgePage(submissions.data, purgeNow)
          await waitForPurge(purge)
          resumeRestriction.resolve()
          return purge
        },
      )
      expect(page.data).toMatchObject({ phase: 'pointers', phaseIndex: 3 })
      expect(await restriction).toEqual([
        { status: 'rejected', reason: expect.objectContaining({ status: 422 }) },
      ])
      expect(await readComplaint()).toMatchObject({ request: { id: request.id }, decision: null })
      expect(await getCopyrightNoticePrivateAggregate(noticeId)).toMatchObject({
        restrictions: [],
        actionIntents: [],
      })
    } finally {
      resumeRestriction.resolve()
      restore()
      await restriction
    }
  })
})
