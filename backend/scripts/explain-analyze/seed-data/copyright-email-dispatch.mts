import assert from 'node:assert/strict'
import { beginTransaction, write } from '@data-stores/psql'
import { seedUuidAtTimestamp } from './common.mts'
import { seedCopyrightEmailIntakeRows } from './copyright-email-intake-rows.mts'

const failedBeforePending = 1_000
const failedAfterPending = 1_000

export async function seedCopyrightEmailDispatch(timestamp: number, pendingCount: number) {
  const pendingEnd = failedBeforePending + pendingCount
  const ids = Array.from({ length: pendingEnd + failedAfterPending }, (_, i) =>
    seedUuidAtTimestamp(timestamp, i),
  )
  const pendingIds = ids.slice(failedBeforePending, pendingEnd)
  const received = new Date(timestamp)
  await using query = await beginTransaction()
  await seedCopyrightEmailIntakeRows(query, ids, received, 'explain-dispatch/')
  const parses = await query(
    `/* seedCopyrightEmailDispatch:parses */
     INSERT INTO copyright_notice_email_intake_parses
       (copyright_notice_email_intake_id, status, sender_email_ciphertext, subject_ciphertext,
        body_ciphertext, error_ciphertext)
     SELECT id, CASE WHEN parsed THEN 'succeeded'::copyright_notice_email_intake_parse_statuses
         ELSE 'failed'::copyright_notice_email_intake_parse_statuses END,
       CASE WHEN parsed THEN 'v1:synthetic-sender' END,
       CASE WHEN parsed THEN 'v1:synthetic-subject' END,
       CASE WHEN parsed THEN 'v1:synthetic-body' END,
       CASE WHEN NOT parsed THEN 'v1:synthetic-failure' END
     FROM (
       SELECT id, ordinality > $2::integer AND ordinality <= $3::integer AS parsed
       FROM unnest($1::uuid[]) WITH ORDINALITY AS item(id, ordinality)
     ) AS fixture`,
    [ids, failedBeforePending, pendingEnd],
  )
  assert.equal(parses.rowCount, ids.length)
  await query.commit()

  return {
    firstWindowEndId: ids[failedBeforePending - 1]!,
    pendingIds,
    seededRows: {
      copyright_notice_email_intake_receipts: ids.length,
      copyright_notice_email_intakes: ids.length,
      copyright_notice_email_intake_parses: ids.length,
      copyright_notice_email_intake_notice_links: 0,
    },
    cleanup: async () => {
      await using cleanup = await beginTransaction()
      await cleanup(`/* permitCopyrightEmailDispatchCleanup */
        SELECT set_config('app.copyright_operational_retention', 'on', true)`)
      await cleanup(
        `/* cleanupCopyrightEmailDispatchParses */ DELETE FROM copyright_notice_email_intake_parses
         WHERE copyright_notice_email_intake_receipt_id = ANY($1::uuid[])`,
        [ids],
      )
      await cleanup(
        `/* cleanupCopyrightEmailDispatchIntakes */ DELETE FROM copyright_notice_email_intakes
         WHERE id = ANY($1::uuid[])`,
        [ids],
      )
      await cleanup(
        `/* cleanupCopyrightEmailDispatchStorage */ DELETE FROM copyright_notice_storage_objects
         WHERE id = ANY($1::uuid[])`,
        [ids],
      )
      // Replay receipts remain retained by schema. They no longer have operational rows.
      await cleanup.commit()
      await write(`/* analyzeCopyrightEmailDispatchCleanup */
        ANALYZE copyright_notice_email_intakes, copyright_notice_email_intake_parses,
          copyright_notice_email_intake_receipts`)
    },
  }
}
