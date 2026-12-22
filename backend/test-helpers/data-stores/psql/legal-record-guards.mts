import { write } from '@data-stores/psql'
import sql from 'sql-template-strings'

export function refundReceipt(sourceId: string) {
  return {
    read: async () =>
      (
        await write(
          sql`/* readGuardedRefund */ SELECT * FROM membership_refunds WHERE membership_source_id=${sourceId}`,
        )
      ).rows,
    rewrite: () =>
      write(
        sql`/* changeRefundAmount */ UPDATE membership_refunds SET amount_minor_units=101 WHERE membership_source_id=${sourceId}`,
      ),
    remove: () =>
      write(
        sql`/* deleteRecentRefund */ DELETE FROM membership_refunds WHERE membership_source_id=${sourceId}`,
      ),
  }
}

export function receiptHold(id: string) {
  return {
    read: async () =>
      (
        await write(
          sql`/* readGuardedReceiptHold */ SELECT * FROM copyright_email_receipt_preservation_holds WHERE id=${id}`,
        )
      ).rows,
    releaseAgain: () =>
      write(
        sql`/* changeReceiptRelease */ UPDATE copyright_email_receipt_preservation_holds SET released_at=released_at + interval '1 second' WHERE id=${id}`,
      ),
    remove: () =>
      write(
        sql`/* deleteReceiptHold */ DELETE FROM copyright_email_receipt_preservation_holds WHERE id=${id}`,
      ),
  }
}

export function decisionRationale(id: string) {
  return {
    read: async () =>
      (
        await write(
          sql`/* readGuardedRationale */ SELECT * FROM copyright_decision_rationales WHERE id=${id}`,
        )
      ).rows,
    rewrite: () =>
      write(
        sql`/* changeDecisionRationale */ UPDATE copyright_decision_rationales SET rationale_ciphertext=rationale_ciphertext || 'x' WHERE id=${id}`,
      ),
    remove: () =>
      write(
        sql`/* deleteRecentRationale */ DELETE FROM copyright_decision_rationales WHERE id=${id}`,
      ),
  }
}

export function actionIntent(id: string) {
  return {
    read: async () =>
      (
        await write(
          sql`/* readGuardedAction */ SELECT * FROM copyright_notice_action_work_items WHERE id=${id}`,
        )
      ).rows,
    complete: () =>
      write(
        sql`/* completeGuardedAction */ UPDATE copyright_notice_action_work_items SET completed_at=now(),completed_at_reason='completed' WHERE id=${id}`,
      ),
    reopen: () =>
      write(
        sql`/* reopenCompletedAction */ UPDATE copyright_notice_action_work_items SET completed_at=NULL,completed_at_reason=NULL WHERE id=${id}`,
      ),
    retarget: (restrictionId: string, noticeId: string) =>
      write(
        sql`/* retargetCompletedAction */ UPDATE copyright_notice_action_work_items SET copyright_notice_id=${noticeId},action='restore',copyright_restriction_id=${restrictionId} WHERE id=${id}`,
      ),
  }
}

export function restorationDeadline(noticeId: string) {
  return {
    read: async () =>
      (
        await write(
          sql`/* readGuardedDeadline */ SELECT * FROM copyright_notice_deadlines WHERE copyright_notice_id=${noticeId}`,
        )
      ).rows,
    resolve: () =>
      write(
        sql`/* resolveGuardedDeadline */ UPDATE copyright_notice_deadlines SET resolved_at=now() WHERE copyright_notice_id=${noticeId}`,
      ),
    reopen: () =>
      write(
        sql`/* reopenResolvedDeadline */ UPDATE copyright_notice_deadlines SET resolved_at=NULL WHERE copyright_notice_id=${noticeId}`,
      ),
    reschedule: () =>
      write(
        sql`/* rescheduleDeadline */ UPDATE copyright_notice_deadlines SET restoration_deadline_at=restoration_deadline_at + interval '1 day' WHERE copyright_notice_id=${noticeId}`,
      ),
    remove: () =>
      write(
        sql`/* deleteDeadline */ DELETE FROM copyright_notice_deadlines WHERE copyright_notice_id=${noticeId}`,
      ),
  }
}
