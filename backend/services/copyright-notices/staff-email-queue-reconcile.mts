import { read, write, type QueryExecutor } from '@data-stores/psql'
import { observeSharedDbScope } from '@data-stores/psql/shared-db-scope-observer'
import { sharedDbCursorScope, sharedDbIdsScope } from '@vouchington/postgres/query-telemetry'
import sql from 'sql-template-strings'
import {
  parseCopyrightSweepPageOptions,
  toCopyrightSweepIdPage,
  type CopyrightSweepIdPage,
  type CopyrightSweepPageOptions,
} from './sweep-id-pages.mts'

/**
 * Pages every live intake by its UUIDv7 primary key, whether or not it has a projection row.
 * The primary key index supplies the order, so a page stops at its `LIMIT`. Eligibility cannot
 * be a predicate here: a rolling deploy leaves stale or missing rows that no index can find, so
 * each run walks a capped window and the job chain resumes from the saved cursor.
 */
export async function searchCopyrightStaffEmailQueueIntakeIds(
  options: CopyrightSweepPageOptions = {},
  query: QueryExecutor = read,
): Promise<CopyrightSweepIdPage> {
  if (options.ids?.length === 0) return toCopyrightSweepIdPage([], options.limit ?? 100)
  const { limit, afterId } = parseCopyrightSweepPageOptions(
    options,
    'Invalid copyright staff email queue reconcile cursor',
  )
  const statement = sql`/* searchCopyrightStaffEmailQueueIntakeIds */
    SELECT id FROM copyright_notice_email_intakes WHERE TRUE`
  if (options.ids) {
    observeSharedDbScope('searchCopyrightStaffEmailQueueIntakeIds', sharedDbIdsScope(options.ids))
    statement.append(sql` AND id = ANY(${options.ids}::uuid[])`)
  } else {
    observeSharedDbScope('searchCopyrightStaffEmailQueueIntakeIds', sharedDbCursorScope(afterId))
  }
  if (afterId) statement.append(sql` AND id > ${afterId}`)
  statement.append(sql` ORDER BY id LIMIT ${limit + 1}`)
  const { rows } = await query<{ id: string }>(statement)
  return toCopyrightSweepIdPage(rows, limit)
}

/**
 * Re-derives the queue projection of one page of intakes and returns how many rows it inserted
 * or changed. Rolling deploys and rollbacks leave rows that the previous release never
 * maintained: missing, still awaiting review, or without a failed-reply bit. The upsert writes
 * only a row whose facts differ, so a second run changes nothing. It takes no lock: a writer
 * that commits between the fact read and the conflict update can be overwritten once, and the
 * next run restores it.
 */
export async function reconcileCopyrightStaffEmailQueueStates(
  intakeIds: readonly string[],
  query: QueryExecutor = write,
): Promise<number> {
  if (intakeIds.length === 0) return 0
  const { rows } = await query<{ id: string }>(sql`/* reconcileCopyrightStaffEmailQueueStates */
    INSERT INTO copyright_notice_email_intake_queue_states AS queue (
      id, received_at, is_visible, is_awaiting_review, has_failed_rejection_reply, has_failed_information_reply
    )
    SELECT id, received_at, is_visible, is_awaiting_review, has_failed_rejection_reply, has_failed_information_reply
    FROM fn_copyright_email_intake_queue_facts(${[...intakeIds]}::uuid[])
    ORDER BY id ASC NULLS LAST
    ON CONFLICT (id) DO UPDATE SET
      is_visible = EXCLUDED.is_visible,
      is_awaiting_review = EXCLUDED.is_awaiting_review,
      has_failed_rejection_reply = EXCLUDED.has_failed_rejection_reply,
      has_failed_information_reply = EXCLUDED.has_failed_information_reply
    WHERE (
      queue.is_visible, queue.is_awaiting_review,
      queue.has_failed_rejection_reply, queue.has_failed_information_reply
    ) IS DISTINCT FROM (
      EXCLUDED.is_visible, EXCLUDED.is_awaiting_review,
      EXCLUDED.has_failed_rejection_reply, EXCLUDED.has_failed_information_reply
    )
    RETURNING queue.id
  `)
  return rows.length
}
