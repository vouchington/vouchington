import { getCopyrightNoticesWorkLimit } from './work-limits.mts'
import { lockCopyrightFormReview } from './form-review-lock.mts'
import { beginTransaction } from '@data-stores/psql'
import { encryptSecret } from '@modules/token-secrets'
import sql from 'sql-template-strings'
import {
  type CopyrightFormGuidance,
  parseCopyrightFormGuidance,
} from './form-screening-guidance.mts'

export type CopyrightFormScreeningAttempt = {
  intakeId: string
  attemptNumber: number
  leaseToken: string
}
type CopyrightFormScreeningResultInput = {
  intakeId: string
  inputSha256: Buffer
  recommendation: 'not_obviously_invalid' | 'invalid_or_spam'
  rationale: string
  guidance: CopyrightFormGuidance
  promptVersion: string
  model: string
}

/** A live duplicate does not run the provider; retries rotate the expired or failed claim. */
export async function claimCopyrightFormScreening(
  intakeId: string,
  claimBefore = new Date(),
): Promise<CopyrightFormScreeningAttempt | null> {
  await using transaction = await beginTransaction()
  if (!(await lockCopyrightFormReview(intakeId, transaction))) return null
  const leaseMinutes = getCopyrightNoticesWorkLimit('screening_lease_minutes')
  const { rows } = await transaction<{ attempt_number: number; execution_token: string }>(sql`
    /* claimCopyrightFormScreening */
    UPDATE copyright_notice_form_screening_executions
    SET attempt_number = CASE WHEN state = 'failed' OR execution_started_at IS NOT NULL
        THEN attempt_number + 1 ELSE attempt_number END,
      started_at = CASE WHEN state = 'failed' OR execution_started_at IS NOT NULL
        THEN statement_timestamp() ELSE started_at END,
      failed_at = NULL, execution_started_at = statement_timestamp(), execution_token = uuidv7(),
      lease_expires_at = statement_timestamp() + ${leaseMinutes} * interval '1 minute'
    WHERE copyright_notice_form_intake_id = ${intakeId}
      AND (state = 'failed' OR (state = 'pending' AND (
        execution_started_at IS NULL OR lease_expires_at <= ${claimBefore}
      )))
    RETURNING attempt_number, execution_token
  `)
  await transaction.commit()
  const claimed = rows[0]
  return claimed
    ? { intakeId, attemptNumber: claimed.attempt_number, leaseToken: claimed.execution_token }
    : null
}

export async function completeCopyrightFormScreening(
  attempt: CopyrightFormScreeningAttempt,
  input: CopyrightFormScreeningResultInput,
): Promise<string | null> {
  if (attempt.intakeId !== input.intakeId) throw new TypeError('Screening attempt intake mismatch')
  const guidance = parseCopyrightFormGuidance(input.guidance)
  await using transaction = await beginTransaction()
  if (!(await lockCopyrightFormReview(attempt.intakeId, transaction))) return null
  const { rows: executions } = await transaction<{
    state: string
    copyright_notice_form_screening_id: string | null
  }>(sql`/* completeCopyrightFormScreening:attempt */
    SELECT state, copyright_notice_form_screening_id
    FROM copyright_notice_form_screening_executions
    WHERE copyright_notice_form_intake_id = ${attempt.intakeId} AND attempt_number = ${attempt.attemptNumber} AND execution_token = ${attempt.leaseToken}
      AND (state = 'completed' OR (state = 'pending' AND lease_expires_at > clock_timestamp()))
  `)
  const execution = executions[0]
  if (!execution || execution.state !== 'pending') {
    await transaction.commit()
    return execution?.state === 'completed' ? execution.copyright_notice_form_screening_id : null
  }
  const purpose = `copyright-form-screening:${input.intakeId}`
  const storedGuidance = {
    ...guidance,
    risk_notes: guidance.risk_notes.slice(
      0,
      getCopyrightNoticesWorkLimit('form_screening_risk_notes_max'),
    ),
  }
  const { rows } = await transaction<{ id: string }>(sql`/* completeCopyrightFormScreening:result */
    INSERT INTO copyright_notice_form_screenings (
      copyright_notice_form_intake_id, input_sha256, prompt_version, model, recommendation,
      rationale_ciphertext, guidance_ciphertext
    ) SELECT intake.id, ${input.inputSha256}, ${input.promptVersion}, ${input.model},
      ${input.recommendation}, ${encryptSecret(input.rationale, purpose)},
      ${encryptSecret(JSON.stringify(storedGuidance), purpose)}
    FROM copyright_notice_form_intakes intake
    JOIN copyright_notice_submissions submission
      ON submission.id = intake.copyright_notice_submission_id
    WHERE intake.id = ${attempt.intakeId}
      AND NOT EXISTS (
        SELECT 1 FROM copyright_notices erased
        WHERE erased.id = intake.copyright_notice_id AND erased.evidence_erased_at IS NOT NULL
      )
    RETURNING id
  `)
  const id = rows[0]?.id
  if (!id) {
    await transaction.commit()
    return null
  }
  const { rowCount } = await transaction(sql`/* completeCopyrightFormScreening */
    UPDATE copyright_notice_form_screening_executions
    SET copyright_notice_form_screening_id = ${id}, completed_at = clock_timestamp(), lease_expires_at = NULL
    WHERE copyright_notice_form_intake_id = ${attempt.intakeId} AND attempt_number = ${attempt.attemptNumber} AND execution_token = ${attempt.leaseToken}
      AND state = 'pending' AND lease_expires_at > clock_timestamp()
  `)
  if (rowCount !== 1) return null
  await transaction.commit()
  return id
}

export async function failCopyrightFormScreening(
  attempt: CopyrightFormScreeningAttempt,
): Promise<void> {
  await using transaction = await beginTransaction()
  if (!(await lockCopyrightFormReview(attempt.intakeId, transaction))) return
  await transaction(sql`/* failCopyrightFormScreening */
    UPDATE copyright_notice_form_screening_executions
    SET failed_at = clock_timestamp(), lease_expires_at = NULL
    WHERE copyright_notice_form_intake_id = ${attempt.intakeId}
      AND attempt_number = ${attempt.attemptNumber} AND execution_token = ${attempt.leaseToken}
      AND state = 'pending' AND lease_expires_at > clock_timestamp()
  `)
  await transaction.commit()
}
