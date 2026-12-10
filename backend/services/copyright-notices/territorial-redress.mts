import { lockCopyrightRepeatInfringerReviewAccounts } from './repeat-infringer-locks.mts'
import { beginTransaction } from '@data-stores/psql'
import {
  advanceCopyrightLastLegalActivityAt,
  lockCopyrightNoticeForLegalWrite,
} from './last-legal-activity.mts'
import { encryptSecret } from '@modules/token-secrets'
import { enqueueBulkApplyCopyrightActions } from '@queues/notifications/enqueues'
import assert from 'http-assert'
import sql from 'sql-template-strings'
import type { PrivateUser } from '@services/users/types'
import { currentUserCanReviewCopyrightNotices } from './authorization.mts'
import { collectKeysetPages } from './bounded-reads.mts'
import { getCopyrightSweepLimits } from './work-limits.mts'
import {
  assertBoundedText,
  assertStaffDisposition,
  type CopyrightStaffDisposition,
  type TerritorialCopyrightJurisdiction,
} from './territorial-fields.mts'
import { territorialLabels } from './territorial-labels.mts'
import { createCopyrightRestoreIntentForReversalInTransaction } from './restoration-reversal.mts'
import { buildCopyrightClaimantDecisionDelivery } from './claimant-decision-notices.mts'
import { buildTerritorialRedressDecisionDelivery } from './territorial-redress-notices.mts'
import {
  createCopyrightStatementDeliveriesInTransaction,
  type CopyrightStatementDeliveryInput,
} from './statement-delivery.mts'
import {
  applyCopyrightConfirmationConsequencesInTransaction,
  enqueueCopyrightStaydownHashes,
} from './staydown-registration.mts'
import {
  insertTerritorialRedressDecision,
  selectExistingTerritorialRedressDecision,
  selectTerritorialRedressRequest,
} from './territorial-redress-sql.mts'

export { submitTerritorialCopyrightRedress } from './territorial-redress-submission.mts'
export type { TerritorialCopyrightRedressRequest } from './territorial-redress-submission.mts'
export type TerritorialCopyrightRedressDecision = {
  id: string
  decided_at: Date
  staff_disposition: CopyrightStaffDisposition
}

export async function recordTerritorialCopyrightRedressDecision(
  actor: PrivateUser,
  noticeId: string,
  redressId: string,
  input: { disposition: unknown; rationale: string },
  jurisdiction: TerritorialCopyrightJurisdiction,
): Promise<TerritorialCopyrightRedressDecision> {
  const labels = territorialLabels(jurisdiction)
  assert(currentUserCanReviewCopyrightNotices(actor), 403, 'Forbidden')
  const disposition = assertStaffDisposition(input.disposition)
  const rationale = assertBoundedText(input.rationale, 50_000, 'rationale is required')
  await using transaction = await beginTransaction()
  const { rows: requests } = await transaction<{ id: string; decision_is_live: boolean }>(
    selectTerritorialRedressRequest(jurisdiction, redressId, noticeId),
  )
  assert(requests[0], 404, labels.redressNotFound)
  assert(requests[0].decision_is_live, 409, 'The decision was superseded')
  if (disposition === 'revoke')
    await lockCopyrightRepeatInfringerReviewAccounts(noticeId, transaction)
  const lockedNotice = await lockCopyrightNoticeForLegalWrite(transaction, noticeId)
  assert(lockedNotice, 404, labels.noticeNotFound)
  const { rows: currentRequests } = await transaction<{ decision_is_live: boolean }>(
    selectTerritorialRedressRequest(jurisdiction, redressId, noticeId),
  )
  assert(currentRequests[0]?.decision_is_live, 409, 'The decision was superseded')
  const { rows: existing } = await transaction<{ id: string }>(
    selectExistingTerritorialRedressDecision(redressId),
  )
  assert(!existing[0], 409, labels.redressDecisionExists)
  const rationaleCiphertext = encryptSecret(
    rationale,
    `${labels.redressDecisionPurpose}:${redressId}`,
  )
  const { rows: identities } = await transaction<{ id: string }>(sql`
    /* recordTerritorialCopyrightRedressDecision:identity */
    INSERT INTO copyright_territorial_redress_decision_identities
      (copyright_territorial_redress_request_id)
    VALUES (${redressId}) RETURNING id`)
  const decisionId = identities[0]?.id
  assert(decisionId, 500, labels.redressDecisionFailed)
  const { rows } = await transaction<TerritorialCopyrightRedressDecision>(
    insertTerritorialRedressDecision(
      decisionId,
      redressId,
      actor.id,
      disposition,
      rationaleCiphertext,
    ),
  )
  const created = rows[0]
  assert(created, 500, labels.redressDecisionFailed)
  const { rowCount } = await transaction(sql`/* recordTerritorialCopyrightRedressDecision:current */
    UPDATE copyright_territorial_redress_requests request SET
      current_staff_decision_identity_id = ${created.id},
      staff_disposition = ${created.staff_disposition}, decided_at = ${created.decided_at},
      decided_by_id = ${actor.id}, rationale_ciphertext = ${rationaleCiphertext}
    WHERE request.id = ${redressId} AND request.current_staff_decision_identity_id IS NULL
      AND EXISTS (
        SELECT 1 FROM copyright_notices notice
        WHERE notice.id = request.copyright_notice_id
          AND notice.current_territorial_decision_identity_id = request.copyright_territorial_decision_id
      )`)
  assert(rowCount === 1, 409, 'The redress request is no longer open for a decision')
  const restoreIntentIds: string[] = []
  const deliveries: CopyrightStatementDeliveryInput[] = []
  let staydownImageIds: string[] = []
  if (disposition === 'revoke') {
    // no-mistakes-disable-next-line query-reached-per-item: collectKeysetPages reads one entity's rows in keyset pages of the configured copyright batch size; each page needs the previous page's last row
    const restrictions = await collectKeysetPages<{ id: string }>(
      getCopyrightSweepLimits().batchSize,
      async (after, limit) => {
        const afterId = after?.id ?? null
        const { rows: page } = await transaction<{ id: string }>(sql`
          /* recordTerritorialCopyrightRedressDecision:restrictions */
          SELECT restriction.id
          FROM copyright_territorial_redress_requests request
          JOIN copyright_restrictions restriction
            ON restriction.authorizing_assessment_id = request.authorizing_assessment_identity_id
          WHERE request.id = ${redressId} AND restriction.lifted_at IS NULL
            AND (${afterId}::uuid IS NULL OR restriction.id > ${afterId}::uuid)
          ORDER BY restriction.id ASC
          LIMIT ${limit}
        `)
        return page
      },
    )
    for (const restriction of restrictions) {
      // oxlint-disable-next-line no-await-in-loop -- one transaction owns each durable restore intent.
      const intent = await createCopyrightRestoreIntentForReversalInTransaction(
        restriction.id,
        transaction,
      )
      restoreIntentIds.push(intent.id)
    }
    staydownImageIds = await applyCopyrightConfirmationConsequencesInTransaction(
      noticeId,
      transaction,
    )
    const claimantNotice = await buildCopyrightClaimantDecisionDelivery(
      { noticeId, event: 'reversed' },
      transaction,
    )
    if (claimantNotice) deliveries.push(claimantNotice)
  }
  const redressNotice = await buildTerritorialRedressDecisionDelivery(
    { noticeId, redressId, disposition, rationale },
    transaction,
  )
  if (redressNotice) deliveries.push(redressNotice)
  await createCopyrightStatementDeliveriesInTransaction(deliveries, transaction)
  await advanceCopyrightLastLegalActivityAt(transaction, lockedNotice)
  await transaction.commit()
  void enqueueBulkApplyCopyrightActions(restoreIntentIds)
  enqueueCopyrightStaydownHashes(staydownImageIds)
  return created
}
