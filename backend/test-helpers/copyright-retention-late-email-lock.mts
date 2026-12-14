import sql from 'sql-template-strings'
import { vi } from 'vitest'
import { psql, type QueryExecutor, write } from '@data-stores/psql'
import { createTestUser } from './index.mts'
import { withTestOwnedPostgresWait } from './postgres-client-lock-observer.mts'
import { getTestPostgresBackendProcessId } from './postgres-lock-wait.mts'
import { copyrightAppealRecommendations } from '../services/copyright-notices/appeal-recommendations.mts'
import { appendCopyrightSubmissionAssessment } from '../services/copyright-notices/compliance.mts'
import { recordCopyrightRepeatInfringerDisposition } from '../services/copyright-notices/repeat-infringer-incidents.mts'
import { purgeCopyrightCase } from '../services/copyright-notices/retention-case-purge-page.mts'
import { acceptCopyrightNoticeAndImposeRestriction } from '../services/copyright-notices/restrictions.mts'
import { appendCopyrightSubmissionGuidance } from '../services/copyright-notices/submission-guidance.mts'
import { readTestRepeatInfringerIncidents } from './copyright-repeat-infringer.mts'
import { liftTestCopyrightRestriction } from './data-stores/psql/copyright-form-reviews.mts'
import { getCopyrightNoticePrivateAggregate } from './services/copyright-notices/private-aggregate.mts'
import {
  publishCopyrightCasePurgeCoverage,
  settleCopyrightCasePurgeFixtureActions,
} from './services/copyright-notices/retention-case-purge-fixture.mts'
import { sendAllCopyrightDeliveries } from './services/copyright-notices/retention-deliveries.mts'

const PURGE_NOW = new Date('2100-01-01T12:00:00.000Z')

/** Review/settle AI run subjects on a fixture case so real `purgeCopyrightCase` can delete it. */
export async function settleCopyrightCaseAiSubjectsForPurge(subject: {
  noticeId: string
  appealSubmissionId: string
  counterNoticeSubmissionId: string
}): Promise<void> {
  const moderator = await createTestUser({ extraRoles: ['moderator'] })
  const initialAggregate = await getCopyrightNoticePrivateAggregate(subject.noticeId)
  const initialSubmission = initialAggregate?.submissions.find(item => item.kind === 'notice')
  const target = initialAggregate?.targets[0]
  if (!initialSubmission || !target) throw new Error('Missing copyright subject case')

  const initialAssessment = await appendCopyrightSubmissionAssessment({
    submissionId: initialSubmission.id,
    assessedAt: new Date(),
    currentUser: moderator,
    substantiallyCompliant: true,
  })
  await acceptCopyrightNoticeAndImposeRestriction({
    noticeId: subject.noticeId,
    targetId: target.id,
    assessmentId: initialAssessment.id,
    imposedAt: new Date(),
    imposedById: moderator.id,
  })
  const afterRestriction = await getCopyrightNoticePrivateAggregate(subject.noticeId)
  const restriction = afterRestriction?.restrictions[0]
  if (!restriction) throw new Error('Missing copyright fixture restriction')
  await liftTestCopyrightRestriction(restriction.id)
  await settleCopyrightCasePurgeFixtureActions(subject.noticeId)
  const { read } = await import('@data-stores/psql')
  const { rows } = await read<{ account_user_id: string }>(sql`
    /* settleCopyrightCaseAiSubjectsForPurge:incidents */
    SELECT account_user_id FROM copyright_repeat_infringer_incidents
    WHERE copyright_notice_id = ${subject.noticeId}::uuid AND is_operative`)
  for (const row of rows) {
    const incidents = await readTestRepeatInfringerIncidents(row.account_user_id)
    for (const incident of incidents) {
      if (incident.copyright_notice_id !== subject.noticeId || !incident.is_operative) continue
      await recordCopyrightRepeatInfringerDisposition({
        currentUser: moderator,
        incidentId: incident.id,
        disposition: 'duplicate',
        rationale: 'Settled for purge concurrency test.',
        recordedAt: new Date(),
      })
    }
  }
  await write(sql`/* settleCopyrightCaseAiSubjectsForPurge:appealReview */
    INSERT INTO copyright_notice_appeal_reviews (
      copyright_notice_submission_id, copyright_restriction_id, reviewed_at, reviewed_by_id,
      action, rationale_ciphertext, manual_fallback_reason_ciphertext
    ) VALUES (
      ${subject.appealSubmissionId}::uuid, ${restriction.id}::uuid, CURRENT_TIMESTAMP,
      ${moderator.id}::uuid, 'reverse', 'settled-rationale', 'settled-manually'
    )`)
  const counterAssessment = await appendCopyrightSubmissionAssessment({
    submissionId: subject.counterNoticeSubmissionId,
    assessedAt: new Date(),
    currentUser: moderator,
    substantiallyCompliant: false,
  })
  await write(sql`/* settleCopyrightCaseAiSubjectsForPurge:counterReview */
    INSERT INTO copyright_notice_counter_notice_reviews (
      copyright_notice_submission_id, copyright_notice_submission_assessment_id,
      reviewed_at, reviewed_by_id, is_accepted, rationale_ciphertext
    ) VALUES (
      ${subject.counterNoticeSubmissionId}::uuid, ${counterAssessment.id}::uuid,
      CURRENT_TIMESTAMP, ${moderator.id}::uuid, false, 'settled-rationale'
    )`)
  await sendAllCopyrightDeliveries(subject.noticeId)
  await publishCopyrightCasePurgeCoverage(subject.noticeId)
}

/** Exercise guidance arriving while real `purgeCopyrightCase` holds the case lock. */
export async function writeLateCopyrightGuidanceAfterPurgeLock(
  noticeId: string,
  input: Parameters<typeof appendCopyrightSubmissionGuidance>[0],
): Promise<boolean> {
  return writeAfterPurgeLock(noticeId, 'appendCopyrightSubmissionGuidance:lockNotice', () =>
    appendCopyrightSubmissionGuidance(input),
  )
}

/** Exercise appeal recommendation arriving while real `purgeCopyrightCase` holds the case lock. */
export async function writeLateCopyrightAppealAfterPurgeLock(
  noticeId: string,
  input: Parameters<typeof copyrightAppealRecommendations.append>[0],
): Promise<boolean> {
  return writeAfterPurgeLock(noticeId, 'appendCopyrightAppealRecommendation:lockNotice', () =>
    copyrightAppealRecommendations.append(input),
  )
}

async function writeAfterPurgeLock<Result>(
  noticeId: string,
  queryMarker: string,
  lateAction: () => Promise<Result>,
): Promise<Result> {
  const locked = Promise.withResolvers<number>()
  const resumePurge = Promise.withResolvers<void>()
  let hooked = false
  const realBegin = psql.beginBoundedTransaction
  const spy = vi.spyOn(psql, 'beginBoundedTransaction').mockImplementation(async options => {
    const transaction = await realBegin(options)
    return new Proxy(transaction, {
      async apply(target, receiver, args: Parameters<QueryExecutor>) {
        const result = await Reflect.apply(target, receiver, args)
        const [statement, parameters] = args
        const text = typeof statement === 'string' ? statement : statement.text
        const values = typeof statement === 'string' ? (parameters ?? []) : statement.values
        if (
          !hooked &&
          text.includes('/* lockCopyrightNoticeForLegalWrite */') &&
          values.flat().includes(noticeId)
        ) {
          hooked = true
          locked.resolve(await getTestPostgresBackendProcessId(target))
          await resumePurge.promise
        }
        return result
      },
    })
  })
  const purge = purgeCopyrightCase(noticeId, PURGE_NOW)
  void purge
    .then(outcome => {
      if (!hooked) locked.reject(new Error(`Purge exited before holding lock: ${String(outcome)}`))
    })
    .catch((err: unknown) => {
      if (!hooked) locked.reject(err)
    })
  try {
    const holderPid = await locked.promise
    return await withTestOwnedPostgresWait(
      {
        holderProcessId: holderPid,
        pool: 'write',
        lock: { kind: 'transaction' },
        queryMarker,
        releaseHolder: async () => {
          resumePurge.resolve()
          await purge.catch(() => {})
        },
      },
      async waitForLock => {
        const lateWrite = lateAction()
        await waitForLock(lateWrite)
        resumePurge.resolve()
        const done = await purge
        if (done !== true) throw new Error(`Expected purge to commit, got ${String(done)}`)
        return lateWrite
      },
    )
  } finally {
    resumePurge.resolve()
    spy.mockRestore()
    await purge.catch(() => {})
  }
}
