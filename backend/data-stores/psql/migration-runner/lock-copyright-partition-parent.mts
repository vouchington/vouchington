import type { QueryExecutor } from '../types.mts'

async function lockCopyrightDecisionParent(
  transaction: QueryExecutor,
  table: string,
): Promise<boolean> {
  switch (table) {
    case 'copyright_notice_lifecycle_changes':
      await transaction(
        '/* cleanupPartitions:lockParent */ LOCK TABLE copyright_notice_lifecycle_changes IN ACCESS EXCLUSIVE MODE',
      )
      return true
    case 'copyright_territorial_decisions':
      await transaction(
        '/* cleanupPartitions:lockParent */ LOCK TABLE copyright_territorial_decisions IN ACCESS EXCLUSIVE MODE',
      )
      return true
    case 'copyright_territorial_redress_decisions':
      await transaction(
        '/* cleanupPartitions:lockParent */ LOCK TABLE copyright_territorial_redress_decisions IN ACCESS EXCLUSIVE MODE',
      )
      return true
    case 'copyright_notice_submission_assessments':
      await transaction(
        '/* cleanupPartitions:lockParent */ LOCK TABLE copyright_notice_submission_assessments IN ACCESS EXCLUSIVE MODE',
      )
      return true
    case 'copyright_notice_email_intake_recommendations':
      await transaction(
        '/* cleanupPartitions:lockParent */ LOCK TABLE copyright_notice_email_intake_recommendations IN ACCESS EXCLUSIVE MODE',
      )
      return true
    default:
      return false
  }
}

async function lockCopyrightReviewParent(
  transaction: QueryExecutor,
  table: string,
): Promise<boolean> {
  switch (table) {
    case 'copyright_notice_email_intake_reviews':
      await transaction(
        '/* cleanupPartitions:lockParent */ LOCK TABLE copyright_notice_email_intake_reviews IN ACCESS EXCLUSIVE MODE',
      )
      return true
    case 'copyright_notice_email_correspondence_reviews':
      await transaction(
        '/* cleanupPartitions:lockParent */ LOCK TABLE copyright_notice_email_correspondence_reviews IN ACCESS EXCLUSIVE MODE',
      )
      return true
    case 'copyright_restriction_administrator_lifts':
      await transaction(
        '/* cleanupPartitions:lockParent */ LOCK TABLE copyright_restriction_administrator_lifts IN ACCESS EXCLUSIVE MODE',
      )
      return true
    case 'copyright_repeat_infringer_dispositions':
      await transaction(
        '/* cleanupPartitions:lockParent */ LOCK TABLE copyright_repeat_infringer_dispositions IN ACCESS EXCLUSIVE MODE',
      )
      return true
    case 'copyright_repeat_infringer_reviews':
      await transaction(
        '/* cleanupPartitions:lockParent */ LOCK TABLE copyright_repeat_infringer_reviews IN ACCESS EXCLUSIVE MODE',
      )
      return true
    default:
      return false
  }
}

export async function lockCopyrightMonthlyParent(
  transaction: QueryExecutor,
  table: string,
): Promise<boolean> {
  if (await lockCopyrightDecisionParent(transaction, table)) return true
  return lockCopyrightReviewParent(transaction, table)
}
