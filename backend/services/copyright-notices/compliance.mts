import { beginTransaction } from '@data-stores/psql'
import { lockCopyrightCaseForSubmission } from './case-write-lock.mts'
import { appendCopyrightSubmissionAssessmentInTransaction } from './compliance-assessment.mts'
import type { AssessmentInput, CopyrightNoticeSubmissionAssessmentRecord } from './types.mts'
export { appendCopyrightSubmissionAssessmentInTransaction } from './compliance-assessment.mts'

export async function appendCopyrightSubmissionAssessment(
  input: AssessmentInput,
): Promise<CopyrightNoticeSubmissionAssessmentRecord> {
  await using transaction = await beginTransaction()
  // ast-grep-ignore: no-three-sequential-awaits -- The case lock precedes the assessment write, and both precede commit on one transaction client.
  const locked = await lockCopyrightCaseForSubmission(input.submissionId, transaction)
  const assessment = await appendCopyrightSubmissionAssessmentInTransaction(
    input,
    transaction,
    locked,
  )
  await transaction.commit()
  return assessment
}
