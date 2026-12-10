import assert from 'node:assert/strict'
import type { TransactionQuery } from '@data-stores/psql'
import { seedUuidAtTimestamp } from './common.mts'
import { seedCopyrightEmailIntakeRows } from './copyright-email-intake-rows.mts'

const failedBeforePending = 1_000
const failedAfterPending = 1_000

export async function seedCopyrightEmailDispatch(
  query: TransactionQuery,
  timestamp: number,
  pendingCount: number,
) {
  const pendingEnd = failedBeforePending + pendingCount
  const ids = Array.from({ length: pendingEnd + failedAfterPending }, (_, i) =>
    seedUuidAtTimestamp(timestamp, i),
  )
  const pendingIds = ids.slice(failedBeforePending, pendingEnd)
  const received = new Date(timestamp)
  await seedCopyrightEmailIntakeRows(query, ids, received, 'explain-dispatch/')
  const parses = await query(
    `/* seedCopyrightEmailDispatch:parses */
     UPDATE copyright_notice_email_intakes intake SET
       parse_status = CASE WHEN parsed THEN 'succeeded'::copyright_notice_email_intake_parse_statuses
         ELSE 'failed'::copyright_notice_email_intake_parse_statuses END,
       parsed_at = CURRENT_TIMESTAMP,
       sender_email_ciphertext = CASE WHEN parsed THEN 'v1:synthetic-sender' END,
       subject_ciphertext = CASE WHEN parsed THEN 'v1:synthetic-subject' END,
       body_ciphertext = CASE WHEN parsed THEN 'v1:synthetic-body' END,
       error_ciphertext = CASE WHEN NOT parsed THEN 'v1:synthetic-failure' END,
       attachments = CASE WHEN parsed THEN '[]'::jsonb END
     FROM (
       SELECT id, ordinality > $2::integer AND ordinality <= $3::integer AS parsed
       FROM unnest($1::uuid[]) WITH ORDINALITY AS item(id, ordinality)
     ) AS fixture WHERE intake.id = fixture.id`,
    [ids, failedBeforePending, pendingEnd],
  )
  assert.equal(parses.rowCount, ids.length)

  return {
    firstWindowEndId: ids[failedBeforePending - 1]!,
    pendingIds,
    seededRows: {
      copyright_notice_email_intakes: ids.length,
    },
  }
}
