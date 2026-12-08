import { decryptSecret } from '@modules/token-secrets'
import assert from 'http-assert'
import sql from 'sql-template-strings'
import type { TransactionQuery } from '@data-stores/psql/types'
import { createDeterministicCopyrightCorrespondenceInTransaction } from './correspondence.mts'
import { createCopyrightDeliveryIntent } from './delivery-intents.mts'
import { copyrightSubmissionPurpose } from './submissions.mts'
import { COPYRIGHT_AI_ASSISTED_SENTENCE } from './statement-of-reasons-wording.mts'
import { collectKeysetPages } from './bounded-reads.mts'
import { getCopyrightSweepLimits } from './work-limits.mts'

/** Called only by the qualifying-deadline transaction after human compliance review. */
export async function createCounterNoticeForwardingInTransaction(
  input: { assessmentId: string; earliestRestorationAt: Date; aiAssisted?: boolean },
  transaction: TransactionQuery,
): Promise<void> {
  const { rows } = await transaction<{
    notice_id: string
    submission_id: string
    body_ciphertext: string
    delivery_intent_id: string
    email_ciphertext: string
  }>(sql`/* createCounterNoticeForwardingInTransaction:counterAndClaimant */
    SELECT submission.copyright_notice_id AS notice_id, submission.id AS submission_id,
      submission.body_ciphertext, recipient.copyright_notice_delivery_work_item_id AS delivery_intent_id,
      recipient.email_ciphertext
    FROM copyright_notice_submissions submission
    JOIN copyright_notice_deadlines deadline
      ON deadline.qualifying_counter_notice_assessment_identity_id = submission.current_assessment_identity_id
    JOIN copyright_notice_delivery_work_items receipt
      ON receipt.copyright_notice_id = submission.copyright_notice_id
      AND receipt.recipient_role = 'claimant' AND receipt.channel = 'email'
      AND receipt.delivery_kind = 'claimant_receipt'
    JOIN copyright_notice_delivery_recipients recipient
      ON recipient.copyright_notice_delivery_work_item_id = receipt.id
    WHERE submission.current_assessment_identity_id = ${input.assessmentId}
      AND submission.current_assessed_by_id IS NOT NULL
      AND submission.current_assessment_is_substantially_compliant
      AND submission.kind = 'counter_notice'
    ORDER BY receipt.id
    LIMIT 1
  `)
  const row = rows[0]
  assert(row, 422, 'A compliant counter-notice requires a claimant delivery recipient')
  const counterNotice = JSON.parse(
    decryptSecret(row.body_ciphertext, copyrightSubmissionPurpose(row.submission_id)),
  ) as {
    name: string
    address: string
    telephone: string
    consentToFederalJurisdiction: boolean
    consentToServiceOfProcess: boolean
    goodFaithMisidentificationUnderPenaltyOfPerjury: boolean
    electronicSignature: string
  }
  // no-mistakes-disable-next-line query-reached-per-item: collectKeysetPages reads one entity's rows in keyset pages of the configured copyright batch size; each page needs the previous page's last row
  const targets = await collectKeysetPages<{ id: string; hosted_use_url: string }>(
    getCopyrightSweepLimits().batchSize,
    async (after, limit) => {
      const { rows: page } = await transaction<{ id: string; hosted_use_url: string }>(
        sql`/* createCounterNoticeForwardingInTransaction:targets */
      SELECT target.id, target.hosted_use_url
      FROM copyright_notice_counter_notice_assessment_targets scoped
      JOIN copyright_notice_targets target ON target.id = scoped.copyright_notice_target_id
      WHERE scoped.copyright_notice_submission_assessment_identity_id = ${input.assessmentId}
        AND (${after?.id ?? null}::uuid IS NULL OR scoped.copyright_notice_target_id > ${after?.id ?? null}::uuid)
      ORDER BY scoped.copyright_notice_target_id
      LIMIT ${limit}
    `,
      )
      return page
    },
  )
  const correspondence = await createDeterministicCopyrightCorrespondenceInTransaction(
    {
      noticeId: row.notice_id,
      submissionId: row.submission_id,
      correspondenceKind: 'counter_notice_forwarding',
      bodyText: [
        renderCounterNoticeForwarding(counterNotice, targets, input.earliestRestorationAt),
        input.aiAssisted ? COPYRIGHT_AI_ASSISTED_SENTENCE : null,
      ]
        .filter(Boolean)
        .join('\n\n'),
    },
    transaction,
  )
  await createCopyrightDeliveryIntent(
    {
      noticeId: row.notice_id,
      submissionId: row.submission_id,
      correspondenceId: correspondence.id,
      recipientUserId: null,
      recipientRole: 'claimant',
      deliveryKind: 'counter_notice_forwarding',
      channel: 'email',
      idempotencyKey: `copyright-assessment:${input.assessmentId}:claimant-forwarding`,
      recipientEmail: decryptSecret(
        row.email_ciphertext,
        `copyright-delivery-recipient:${row.delivery_intent_id}`,
      ),
    },
    transaction,
  )
}

function renderCounterNoticeForwarding(
  notice: {
    name: string
    address: string
    telephone: string
    consentToFederalJurisdiction: boolean
    consentToServiceOfProcess: boolean
    goodFaithMisidentificationUnderPenaltyOfPerjury: boolean
    electronicSignature: string
  },
  targets: Array<{ id: string; hosted_use_url: string }>,
  earliestRestorationAt: Date,
): string {
  return [
    'Voucha received the following counter-notice under 17 U.S.C. 512(g).',
    '',
    `Name: ${notice.name}`,
    `Address: ${notice.address}`,
    `Telephone: ${notice.telephone}`,
    'Material identified for restoration:',
    ...targets.flatMap(target => [
      `- Target ID: ${target.id}`,
      `  Hosted URL: ${target.hosted_use_url}`,
    ]),
    `Statement under penalty of perjury: I have a good faith belief that the material was removed or disabled as a result of mistake or misidentification. ${notice.goodFaithMisidentificationUnderPenaltyOfPerjury ? 'Accepted.' : 'Not accepted.'}`,
    `Consent to federal jurisdiction: I consent to the jurisdiction of the Federal District Court for the judicial district in which my address is located, or, if my address is outside the United States, any judicial district in which Voucha may be found. ${notice.consentToFederalJurisdiction ? 'Accepted.' : 'Not accepted.'}`,
    `Consent to service of process: I will accept service of process from the person who provided the notification under subsection (c)(1)(C), or an agent of that person. ${notice.consentToServiceOfProcess ? 'Accepted.' : 'Not accepted.'}`,
    `Electronic signature: ${notice.electronicSignature}`,
    '',
    `Unless we receive qualifying notice of a court action before then, we may restore the material on or after ${earliestRestorationAt.toISOString()}.`,
  ].join('\n')
}
