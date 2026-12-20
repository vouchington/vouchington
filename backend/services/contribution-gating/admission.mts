import { beginTransaction, writeAdmissionLease } from '@data-stores/psql'
import sql from 'sql-template-strings'
import { normalizeContributionAdmissionAudit } from './admission-audit.mts'
import {
  LostContributionAdmissionLeaseError,
  RejectedContributionAdmissionPreconditionError,
  isTerminalContributionAdmissionMutationError,
} from './admission-errors.mts'
import { recordContributionAdmissionConsumption } from './admission-quota.mts'
import {
  assertContributionAdmissionCapacityOrReject,
  RejectedContributionAdmissionCapacityError,
} from './admission-capacity-rejection.mts'
import { startAdmissionLeaseKeeper } from './admission-lease-keeper.mts'
import { renewContributionAdmissionLease } from './admission-lease-renewal.mts'
import { renewContributionAdmissionLeaseFromWritePool } from './admission-lease-renewal-write-pool.mts'
import {
  claimContributionAdmission,
  markContributionAdmissionRetryableFailure,
} from './admission-reservations.mts'
import { contributionAdmissionConsumptionMode } from './policy.mts'
import type { ContributionAdmissionInput, ContributionAdmissionResult } from './admission-types.mts'
import { publishFinalizedContributionResponse } from './publish-finalized-response.mts'
import {
  committedContributionPostIdFor,
  getCommittedContributionAdmissionResponse,
  isContributionAdmissionCommitted,
} from './admission-response.mts'
import { cleanupRejectedContributionAdmission } from './admission-rejection-cleanup.mts'
import { CONTRIBUTION_ADMISSION_REPLAY_RETENTION_MINUTES } from './admission-replay-retention.mts'
import {
  postTypeCooldownApplies,
  withAdmissionPostTypeCooldown,
} from '@services/user-rate-limits/config'
import { throwPostWriteSerializationConflict } from '@modules/utils/serialization-conflict'

export { hashAdmissionIntent } from './admission-intent.mts'
export { resolveAdmissionIdentity } from './admission-intent.mts'
export { pruneExpiredContributionAdmissions } from './admission-reservations.mts'
export type { ContributionAdmissionInput, ContributionAdmissionResult } from './admission-types.mts'

function requiresCapacityCheck<T>(
  input: ContributionAdmissionInput<T>,
): input is ContributionAdmissionInput<T> &
  Required<Pick<ContributionAdmissionInput<T>, 'policy' | 'source'>> {
  return Boolean(input.policy && input.source && !input.capacityExempt)
}

/** Claims before mutation; the mutation, quota, and replay response commit atomically. */
export async function runContributionAdmission<T>(
  input: ContributionAdmissionInput<T>,
): Promise<ContributionAdmissionResult<T>> {
  const audit = normalizeContributionAdmissionAudit(input)
  const claim = await claimContributionAdmission(
    input.actorId,
    input.idempotencyKey,
    input.intent,
    audit,
  )
  if (claim.kind === 'replay') return { ...claim, response: claim.response as T }
  if (claim.kind !== 'claimed') return claim
  const leaseKeeper = startAdmissionLeaseKeeper(() =>
    renewContributionAdmissionLeaseFromWritePool(claim.reservationId, claim.leaseToken),
  )
  let committedResult: { kind: 'created'; response: T } | undefined
  let commitMayHaveSucceeded = false
  let cooldownEnabled = false
  const cleanupRejectedAdmission = () =>
    cleanupRejectedContributionAdmission(claim.reservationId, claim.leaseToken)
  try {
    if (!(await leaseKeeper.ensureOwned())) return { kind: 'in_progress', retryAfterSeconds: 1 }
    try {
      await input.beforeCapacity?.()
    } catch (err) {
      throw new RejectedContributionAdmissionPreconditionError(err)
    }
    if (
      !(await renewContributionAdmissionLeaseFromWritePool(claim.reservationId, claim.leaseToken))
    )
      return { kind: 'in_progress', retryAfterSeconds: 1 }
    if (requiresCapacityCheck(input)) {
      const { policy, source } = input
      await using query = await beginTransaction()
      await assertContributionAdmissionCapacityOrReject(query, input.actorId, source, policy)
      await query.commit()
    }
    try {
      await input.beforeCommit?.()
    } catch (err) {
      throw new RejectedContributionAdmissionPreconditionError(err)
    }
    cooldownEnabled = postTypeCooldownApplies(audit.postType)
    await using query = await beginTransaction({ serializable: cooldownEnabled })
    const response = await withAdmissionPostTypeCooldown(cooldownEnabled, () =>
      input.execute(query),
    )
    // lock-reason: prevents: committing a post after takeover between lease renewal and commit; writer: claimContributionAdmission replaces the lease.
    const reservation = await query(sql`/* runContributionAdmission.lockReservation */
      SELECT id FROM post_admission_reservations
      WHERE id = ${claim.reservationId} FOR UPDATE`)
    if (reservation.rowCount !== 1) throw new LostContributionAdmissionLeaseError()
    if (requiresCapacityCheck(input))
      await assertContributionAdmissionCapacityOrReject(
        query,
        input.actorId,
        input.source,
        input.policy,
      )
    // Takeover must first lock the reservation we hold through commit. Check the token
    // and expiry against the latest heartbeat outside the fixed SERIALIZABLE snapshot.
    const committedAt = await renewContributionAdmissionLease(
      cooldownEnabled ? writeAdmissionLease : query,
      claim.reservationId,
      claim.leaseToken,
    )
    if (!committedAt) throw new LostContributionAdmissionLeaseError()
    if (requiresCapacityCheck(input))
      await recordContributionAdmissionConsumption(
        query,
        claim.reservationId,
        input.actorId,
        input.source,
        committedAt,
        contributionAdmissionConsumptionMode(input.policy),
      )
    await query(sql`/* runContributionAdmission.commit */
      WITH terminal AS (
        SELECT ${committedAt}::timestamptz AS committed_at
      )
      UPDATE post_admission_reservations r SET response = ${JSON.stringify(response)}::jsonb,
        replay_metadata = ${JSON.stringify({ route: audit.route, scope: audit.scope, finalization: 'pending' })}::jsonb,
        committed_post_id = ${committedContributionPostIdFor(audit, response)}, committed_status = 'created',
        committed_at = terminal.committed_at,
        expires_at = terminal.committed_at + ${CONTRIBUTION_ADMISSION_REPLAY_RETENTION_MINUTES} * INTERVAL '1 minute',
        retention_expires_at = terminal.committed_at + ${CONTRIBUTION_ADMISSION_REPLAY_RETENTION_MINUTES} * INTERVAL '1 minute'
      FROM terminal
      WHERE r.id = ${claim.reservationId}`)
    await query(sql`/* runContributionAdmission.recordAttemptResult */
      INSERT INTO post_admission_attempt_results (post_admission_attempt_id, committed_at)
      SELECT id, ${committedAt} FROM post_admission_attempts
      WHERE reservation_id = ${claim.reservationId} AND lease_token = ${claim.leaseToken}`)
    commitMayHaveSucceeded = true
    const result = { kind: 'created', response } as const

    await query.commit()
    if (result.kind === 'created') {
      committedResult = result
      const published = await publishFinalizedContributionResponse<T>({
        reservationId: claim.reservationId,
        leaseToken: claim.leaseToken,
      })
      if (published.kind !== 'published') {
        if (input.callerCanReplayIdempotencyIdentity === false)
          return {
            kind: 'created',
            response: await getCommittedContributionAdmissionResponse<T>(claim.reservationId),
          }
        return { kind: 'in_progress', retryAfterSeconds: 1 }
      }
      return { kind: 'created', response: published.response }
    }
    return result
  } catch (err) {
    if (committedResult)
      return input.callerCanReplayIdempotencyIdentity === false
        ? committedResult
        : { kind: 'in_progress', retryAfterSeconds: 1 }
    if (commitMayHaveSucceeded && (await isContributionAdmissionCommitted(claim.reservationId))) {
      if (input.callerCanReplayIdempotencyIdentity === false)
        return {
          kind: 'created',
          response: await getCommittedContributionAdmissionResponse<T>(claim.reservationId),
        }
      return { kind: 'in_progress', retryAfterSeconds: 1 }
    }
    if (err instanceof LostContributionAdmissionLeaseError) {
      return { kind: 'in_progress', retryAfterSeconds: 1 }
    }
    if (err instanceof RejectedContributionAdmissionPreconditionError) {
      await leaseKeeper.stop()
      await cleanupRejectedAdmission()
      throw err.reason
    }
    if (err instanceof RejectedContributionAdmissionCapacityError) {
      await cleanupRejectedAdmission()
      throw err.reason
    }
    if (isTerminalContributionAdmissionMutationError(err)) {
      await cleanupRejectedAdmission()
      throw err
    }
    await markContributionAdmissionRetryableFailure(claim.reservationId, claim.leaseToken, err)
    if (cooldownEnabled) throwPostWriteSerializationConflict(err)
    throw err
  } finally {
    await leaseKeeper.stop()
  }
}
