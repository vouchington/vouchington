import { createHash } from 'node:crypto'
import { beginTransaction } from '@data-stores/psql'
import type { TransactionQuery } from '@data-stores/psql/types'
import { encryptSecret } from '@modules/token-secrets'
import assert from 'http-assert'
import sql from 'sql-template-strings'
import type { PrivateUser } from '@services/users/types'
import { findCurrentCopyrightJurisdictionPolicy } from './jurisdiction-policy.mts'
import {
  assertIdempotencyKey,
  parseTerritorialNoticeFields,
  sameSha256,
  territorialRequestSha256,
  territorialCopyrightUnavailableMessage,
  type TerritorialCopyrightJurisdiction,
  type TerritorialNoticeRequest,
  type EuTerritorialNoticeRequest,
} from './territorial-fields.mts'
import { createEuCopyrightReceiptDelivery } from './territorial-notice-receipt-delivery.mts'
import { territorialLabels } from './territorial-labels.mts'
import { recordCopyrightTrustedFlaggerMatch } from './trusted-flagger-match.mts'
import {
  existingReceiptQuery,
  insertAcknowledgmentQuery,
  insertReceiptQuery,
  insertRoutingQuery,
} from './territorial-notice-receipt-sql.mts'

export type TerritorialCopyrightNoticeReceipt = {
  notice_id: string
  receipt_id: string
  acknowledgment_id: string
  route_destination: 'staff_queue'
  is_duplicate: boolean
}

export type TerritorialNoticeRequester = { user: PrivateUser | null; identity: string }
type TerritorialReceiptRow = Omit<TerritorialCopyrightNoticeReceipt, 'is_duplicate'> & {
  request_sha256: Uint8Array
}

export async function receiveTerritorialCopyrightNotice(
  requester: TerritorialNoticeRequester,
  jurisdiction: TerritorialCopyrightJurisdiction,
  idempotencyKey: string,
  request: TerritorialNoticeRequest | EuTerritorialNoticeRequest,
): Promise<TerritorialCopyrightNoticeReceipt> {
  await using transaction = await beginTransaction()
  const receipt = await receiveTerritorialCopyrightNoticeInTransaction(
    requester,
    jurisdiction,
    idempotencyKey,
    request,
    transaction,
  )
  await transaction.commit()
  return receipt
}

async function readExistingTerritorialReceipt(
  transaction: TransactionQuery,
  jurisdiction: TerritorialCopyrightJurisdiction,
  identitySha256: Buffer,
  idempotencyKey: string,
  requestSha256: Buffer,
): Promise<TerritorialCopyrightNoticeReceipt | null> {
  const { rows } = await transaction<TerritorialReceiptRow>(
    existingReceiptQuery(jurisdiction, identitySha256, idempotencyKey),
  )
  const existing = rows[0]
  if (!existing) return null
  assert(
    sameSha256(existing.request_sha256, requestSha256),
    409,
    'Idempotency-Key was reused for a different request',
  )
  return {
    notice_id: existing.notice_id,
    receipt_id: existing.receipt_id,
    acknowledgment_id: existing.acknowledgment_id,
    route_destination: existing.route_destination,
    is_duplicate: true,
  }
}

export async function receiveTerritorialCopyrightNoticeInTransaction(
  requester: TerritorialNoticeRequester,
  jurisdiction: TerritorialCopyrightJurisdiction,
  idempotencyKey: string,
  request: TerritorialNoticeRequest | EuTerritorialNoticeRequest,
  transaction: TransactionQuery,
): Promise<TerritorialCopyrightNoticeReceipt> {
  assertIdempotencyKey(idempotencyKey)
  const fields = parseTerritorialNoticeFields(request, jurisdiction)
  const requestSha256 = territorialRequestSha256(fields)
  const identitySha256 = createHash('sha256').update(requester.identity).digest()
  const approval = await findCurrentCopyrightJurisdictionPolicy(jurisdiction, transaction)
  const existing = await readExistingTerritorialReceipt(
    transaction,
    jurisdiction,
    identitySha256,
    idempotencyKey,
    requestSha256,
  )
  if (existing) return existing
  assert(approval, 403, territorialCopyrightUnavailableMessage(jurisdiction))
  const labels = territorialLabels(jurisdiction)
  const purpose = `${labels.noticePurpose}:${idempotencyKey}`
  const failure = labels.noticeFailed
  await transaction(sql`/* receiveTerritorialCopyrightNotice:savepoint */
    SAVEPOINT territorial_notice_receipt`)
  const { rows: notices } = await transaction<{ id: string }>(
    sql`/* receiveTerritorialCopyrightNotice:notice */
    INSERT INTO copyright_notices (
      jurisdiction, legal_basis, received_at, claimant_user_id, claimant_contact_ciphertext,
      claimant_display_name, work_description, policy_version
    )
    SELECT
      ${jurisdiction}, 'copyright', CURRENT_TIMESTAMP, ${requester.user?.id ?? null},
      ${encryptSecret(fields.contact, `${purpose}:contact`)},
      ${'notifierName' in fields ? fields.notifierName : null},
      ${fields.contentDescription}, policy.policy_version
    FROM copyright_jurisdiction_policy_approvals policy
    WHERE policy.id = ${approval.id}
      AND policy.jurisdiction = ${jurisdiction}
      AND NOT EXISTS (
        SELECT 1 FROM copyright_jurisdiction_policy_withdrawals withdrawal
        WHERE withdrawal.copyright_jurisdiction_policy_approval_id = policy.id
      )
    RETURNING id
  `,
  )
  const notice = notices[0]
  if (!notice) {
    await transaction(sql`/* receiveTerritorialCopyrightNotice:rollbackNotice */
      ROLLBACK TO SAVEPOINT territorial_notice_receipt`)
    await transaction(sql`/* receiveTerritorialCopyrightNotice:releaseNotice */
      RELEASE SAVEPOINT territorial_notice_receipt`)
    assert(false, 403, territorialCopyrightUnavailableMessage(jurisdiction))
  }
  if (jurisdiction === 'eu_dsa') await recordCopyrightTrustedFlaggerMatch(notice.id, transaction)
  const { rows: receipts } = await transaction<{ id: string }>(
    insertReceiptQuery(
      jurisdiction,
      notice.id,
      approval.id,
      requester.user?.id ?? null,
      identitySha256,
      idempotencyKey,
      requestSha256,
      fields.hostedUseUrl,
      encryptSecret(fields.grounds, `${purpose}:grounds`),
      'notifierEmail' in fields
        ? encryptSecret(fields.notifierEmail, `${purpose}:notifier_email`)
        : null,
      'goodFaithStatement' in fields ? fields.goodFaithStatement : null,
    ),
  )
  const receipt = receipts[0]
  if (!receipt) {
    await transaction(sql`/* receiveTerritorialCopyrightNotice:rollbackDuplicate */
      ROLLBACK TO SAVEPOINT territorial_notice_receipt`)
    await transaction(sql`/* receiveTerritorialCopyrightNotice:releaseDuplicate */
      RELEASE SAVEPOINT territorial_notice_receipt`)
    const concurrent = await readExistingTerritorialReceipt(
      transaction,
      jurisdiction,
      identitySha256,
      idempotencyKey,
      requestSha256,
    )
    assert(concurrent, 409, 'Idempotency-Key was reused for a different request')
    return concurrent
  }
  await transaction(sql`/* receiveTerritorialCopyrightNotice:release */
    RELEASE SAVEPOINT territorial_notice_receipt`)
  await transaction(insertRoutingQuery(receipt.id))
  const { rows: acknowledgments } = await transaction<{ id: string }>(
    insertAcknowledgmentQuery(receipt.id),
  )
  const acknowledgment = acknowledgments[0]
  assert(acknowledgment, 500, failure)
  if ('notifierEmail' in fields)
    await createEuCopyrightReceiptDelivery(
      {
        noticeId: notice.id,
        notifierEmail: fields.notifierEmail,
        requesterUserId: requester.user?.id ?? null,
      },
      transaction,
    )
  return {
    notice_id: notice.id,
    receipt_id: receipt.id,
    acknowledgment_id: acknowledgment.id,
    route_destination: 'staff_queue',
    is_duplicate: false,
  }
}
