import type { Edge, Phase } from './retention-case-purge-child-path.mts'

const link: Edge = [
  'copyright_notice_email_intakes',
  ['copyright_notice_id'],
  ['id'],
  ['id'],
  ['id'],
  ['id'],
]

function intakeChild(table: string, fkColumn: string, keyColumn = 'id'): Phase {
  return [table, [link, [table, [fkColumn], ['id'], [keyColumn], [keyColumn], [keyColumn]]], null]
}

function receiptDeliveryChild(table: string, fkColumn: string): Phase {
  const work: Edge = [
    'copyright_notice_delivery_work_items',
    ['copyright_notice_email_intake_id'],
    ['id'],
    ['id'],
    ['id'],
    ['id'],
  ]
  return [table, [link, work, [table, [fkColumn], ['id'], ['id'], ['id'], ['id']]], null]
}

/** Exclusive linked-intake ciphertext branches, after case-owned correspondence is drained. */
export const COPYRIGHT_CASE_EMAIL_PRIVATE_PATHS: readonly Phase[] = [
  receiptDeliveryChild(
    'copyright_notice_delivery_recipients',
    'copyright_notice_delivery_work_item_id',
  ),
  intakeChild('copyright_notice_delivery_work_items', 'copyright_notice_email_intake_id'),
  intakeChild('copyright_decision_rationales', 'copyright_notice_email_intake_id'),
  intakeChild('copyright_notice_email_intake_reviews', 'copyright_notice_email_intake_id'),
  intakeChild(
    'copyright_notice_email_intake_recommendation_runs',
    'copyright_notice_email_intake_id',
  ),
  intakeChild('copyright_notice_email_intake_recommendations', 'copyright_notice_email_intake_id'),
  intakeChild(
    'copyright_notice_email_reviewed_recommendations',
    'copyright_notice_email_intake_id',
    'copyright_notice_email_intake_id',
  ),
  intakeChild(
    'copyright_notice_email_intake_recommendation_identities',
    'copyright_notice_email_intake_id',
  ),
]

/** Link removal follows private intake children and precedes correspondence rows it references. */
export const COPYRIGHT_CASE_EMAIL_LINK_PHASE: Phase = [
  'copyright_notice_email_intakes',
  [link],
  "link_kind = 'thread'",
]
