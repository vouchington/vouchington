import { beginTransaction } from '@data-stores/psql'
import { observeSharedDbScope } from '@data-stores/psql/shared-db-scope-observer'
import { sharedDbIdsScope } from '@vouchington/postgres/query-telemetry'
import type { PrivateUser } from '@services/users/types'
import { assertNotSuspended } from '@services/users'
import { currentUserCanReviewCopyrightNotices } from './authorization.mts'
import { buildCopyrightStaffEmailIntakeQueueQuery } from './read-models-staff-email-intakes-sql.mts'
import {
  getCopyrightEmailThreadGraphMaxRows,
  getCopyrightStaffEmailQueueInspectedRowCap,
} from './config.mts'
import {
  copyrightEmailReviewPath,
  type CopyrightEmailReviewPath,
} from './email-thread-review-path.mts'

export type CopyrightStaffEmailIntakeQueueItem = {
  id: string
  received_at: Date
  // 'unparsed' until the SES worker records a parse; a stuck parse stays here for staff to see.
  parse_status: 'succeeded' | 'failed' | 'unparsed'
  recommendation_id: string | null
  review_path: CopyrightEmailReviewPath
  linked_notice_id: string | null
  // Why staff see it: still unreviewed, or the reply to its declined intake failed or bounced.
  waiting_reason: 'awaiting_review' | 'reply_failed' | 'reply_bounced'
  // `received_at` while unreviewed; the time the reply failed or bounced otherwise.
  waiting_since: Date
}

// Names the `(received_at, id)` ascending keyset below; cursors encoded under another scope are
// rejected, so a cursor from a different list can never seek into this one.
export const copyrightStaffEmailIntakeQueueCursorScope =
  'copyright-email-intakes:staff-queue:received-at-asc-id-asc'

export async function searchCopyrightStaffEmailIntakes(
  currentUser: PrivateUser,
  options: {
    limit: number
    after?: { timestamp: string; id: string }
    intakeIds?: readonly string[]
  },
): Promise<{
  intakes: Array<CopyrightStaffEmailIntakeQueueItem & { cursor_received_at: string }>
  hasNextPage: boolean
  endCursor: { timestamp: string; id: string } | null
}> {
  assertNotSuspended(currentUser)
  if (!currentUserCanReviewCopyrightNotices(currentUser)) {
    return { intakes: [], hasNextPage: false, endCursor: null }
  }
  if (options.intakeIds?.length === 0) return { intakes: [], hasNextPage: false, endCursor: null }
  const maxGraphRows = await getCopyrightEmailThreadGraphMaxRows()
  const { query, afterParameterOffset } = buildCopyrightStaffEmailIntakeQueueQuery({
    ...options,
    maxGraphRows,
    inspectedRowCap: getCopyrightStaffEmailQueueInspectedRowCap(),
  })
  const identity = Symbol('searchCopyrightStaffEmailIntakes')
  const scope = sharedDbIdsScope(options.intakeIds)
  // Diagnose the values of the actual query before allocating a transaction. The same query is
  // executed below; completion describes its actual rows only after COMMIT succeeds.
  observeSharedDbScope('searchCopyrightStaffEmailIntakes', scope, {
    phase: 'start',
    identity,
    actorId: currentUser.id,
    after: options.after
      ? {
          timestamp: query.values[afterParameterOffset],
          id: query.values[afterParameterOffset + 1],
        }
      : undefined,
    limit: options.limit,
    sqlLimit: query.values.at(-1),
  })
  await using transaction = await beginTransaction()
  const { rows } = await transaction<{
    id: string
    received_at: Date
    parse_status: 'succeeded' | 'failed' | 'unparsed'
    recommendation_id: string | null
    link_kind: 'initial' | 'thread' | null
    linked_notice_id: string | null
    reply_state: 'failed' | 'bounced' | null
    reply_since: Date | null
    cursor_received_at: string
    has_duplicate_message_id: boolean
    has_ancestor_notice_conflict: boolean
    has_reply_reference: boolean
    matches_filters: boolean
    reached_scan_cap: boolean
  }>(query)
  await transaction.commit()
  observeSharedDbScope('searchCopyrightStaffEmailIntakes', scope, {
    phase: 'completed',
    identity,
    rowCount: rows.length,
    first: rows[0] ? { id: rows[0].id, timestamp: rows[0].cursor_received_at } : undefined,
  })
  const matches = rows.filter(row => row.matches_filters)
  const tail = rows.at(-1)
  // Keep the matching lookahead reachable. Otherwise continue past the last inspected row.
  // Hitting the cap at the last intake still reports has_next_page, even on an empty page.
  // One more request confirms the end with an empty terminal page.
  const continuation =
    matches.length > options.limit
      ? matches[options.limit - 1]
      : tail?.reached_scan_cap
        ? tail
        : undefined
  return {
    intakes: matches.slice(0, options.limit).map(row => ({
      id: row.id,
      received_at: row.received_at,
      parse_status: row.parse_status,
      recommendation_id: row.recommendation_id,
      review_path: copyrightEmailReviewPath(row),
      linked_notice_id: row.linked_notice_id,
      waiting_reason: row.reply_state ? `reply_${row.reply_state}` : 'awaiting_review',
      waiting_since: row.reply_since ?? row.received_at,
      cursor_received_at: row.cursor_received_at,
    })),
    hasNextPage: continuation !== undefined,
    endCursor: continuation
      ? { timestamp: continuation.cursor_received_at, id: continuation.id }
      : null,
  }
}
