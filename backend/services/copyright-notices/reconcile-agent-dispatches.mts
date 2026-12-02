import { read, type QueryOptions } from '@data-stores/psql'
import { buildPageInfo, decodeUuidCursor, encodeCursor, isSimpleCursor } from '@modules/pagination'
import type { PageInfo } from '@voucha/types/pagination'
import assert from 'http-assert'
import sql from 'sql-template-strings'
import { observeSharedDbScope } from '@data-stores/psql/shared-db-scope-observer'
import { sharedDbCursorScope, sharedDbIdsScope } from '@vouchington/postgres/query-telemetry'
import {
  buildPendingCopyrightEmailDispatchesQuery,
  buildPendingFormScreeningDispatchesQuery,
} from './pending-agent-dispatches-query.mts'
import { buildPendingCopyrightEmailDispatchWalk } from './pending-email-dispatch-walk.mts'
import { buildPendingCopyrightFormEffectDispatchesQuery } from './pending-form-effect-dispatches-query.mts'
import { buildPendingCopyrightSubmissionDispatchesQuery } from './pending-submission-dispatches-query.mts'
import {
  copyrightNoticesAdditionalMaxValues,
  getCopyrightNoticesWorkLimit,
} from './work-limits.mts'

export type CopyrightAgentDispatch =
  | { kind: 'email'; intakeId: string }
  | { kind: 'form-screening'; submissionId: string }
  | { kind: 'form-effect'; submissionId: string }
  | { kind: 'appeal'; submissionId: string }
  | { kind: 'submission-guidance'; submissionId: string }

type CopyrightAgentDispatchPage = {
  results: CopyrightAgentDispatch[]
  page_info: PageInfo
}

/**
 * Durable sweep for post-commit enqueue failures and exhausted queue retries, ordered by intake
 * or submission ID within a stage. Staff decisions make email recommendations unnecessary,
 * including decisions made while intake was paused.
 *
 * The scheduled email and submission dispatch walks can return an empty page with `has_next_page`.
 * At the inspection cap without an eligible lookahead, `end_cursor` encodes the last inspected
 * intake or submission ID. With an eligible lookahead, the cursor encodes the last returned ID
 * so the next page can include the lookahead.
 */
export async function getPendingCopyrightAgentDispatches(
  options: QueryOptions & {
    after?: string
    limit?: number
    ids?: readonly string[]
    kind: CopyrightAgentDispatch['kind']
  },
): Promise<CopyrightAgentDispatchPage> {
  const limit = options.limit ?? 100
  assert(
    Number.isInteger(limit) && limit > 0 && limit <= 100,
    422,
    'limit must be between 1 and 100',
  )
  const cursor = options.after
    ? decodeUuidCursor(options.after, isSimpleCursor, 'Invalid copyright agent dispatch cursor')
    : null
  observeSharedDbScope(
    'getPendingCopyrightAgentDispatches',
    options.ids === undefined ? sharedDbCursorScope(cursor?.id) : sharedDbIdsScope(options.ids),
  )
  if (options.kind !== 'email') {
    return getPendingSubmissionDispatches(options.kind, cursor?.id, options.ids, limit, options)
  }
  if (options.ids === undefined) {
    return walkPendingCopyrightEmailDispatches(cursor?.id, limit, options)
  }
  const query = buildPendingCopyrightEmailDispatchesQuery()
  query.append(sql` AND intake.id = ANY(${[...options.ids]}::uuid[])`)
  if (cursor) query.append(sql` AND intake.id > ${cursor.id}`)
  query.append(sql`\n    ORDER BY intake.id LIMIT ${limit + 1}`)
  const { rows } = await read<{ id: string }>(query, options)
  const page = rows.slice(0, limit)
  return {
    results: page.map(({ id }) => ({ kind: 'email', intakeId: id })),
    page_info: buildPageInfo(page, {
      hasNextPage: rows.length > limit,
      getCursor: row => ({ id: row.id }),
    }),
  }
}

async function getPendingSubmissionDispatches(
  kind: Exclude<CopyrightAgentDispatch['kind'], 'email'>,
  after: string | undefined,
  ids: readonly string[] | undefined,
  limit: number,
  options: QueryOptions,
): Promise<CopyrightAgentDispatchPage> {
  const query =
    kind === 'form-screening'
      ? buildPendingFormScreeningDispatchesQuery(after, ids, limit)
      : kind === 'form-effect'
        ? buildPendingCopyrightFormEffectDispatchesQuery(after, ids, limit)
        : buildPendingCopyrightSubmissionDispatchesQuery(kind, after, ids, limit)
  const { rows } = await read<{
    id: string
    is_pending: boolean | null
    reached_scan_cap: boolean
  }>(query, options)
  const pending = rows.filter(row => row.is_pending)
  const page = pending.slice(0, limit)
  const tail = rows.at(-1)
  const hasLookahead = pending.length > limit
  const pageInfo = buildPageInfo(page, {
    hasNextPage: hasLookahead || tail?.reached_scan_cap === true,
    getCursor: row => ({ id: row.id }),
  })
  // With lookahead, resume after the last dispatch so the next page can return the lookahead.
  if (!hasLookahead && tail?.reached_scan_cap) pageInfo.end_cursor = encodeCursor({ id: tail.id })
  return {
    results: page.map(({ id }) => ({ kind, submissionId: id })),
    page_info: pageInfo,
  }
}

async function walkPendingCopyrightEmailDispatches(
  after: string | undefined,
  limit: number,
  options: QueryOptions,
): Promise<CopyrightAgentDispatchPage> {
  const inspectedRowCap = getCopyrightNoticesWorkLimit('agent_email_inspected_row_cap')
  const query = buildPendingCopyrightEmailDispatchWalk(
    after,
    inspectedRowCap,
    copyrightNoticesAdditionalMaxValues.agent_email_inspected_row_cap,
  )
  const { rows } = await read<{ id: string; eligible: boolean }>(query, options)
  const eligible = rows.filter(row => row.eligible)
  const page = eligible.slice(0, limit)
  const hasLookahead = eligible.length > limit
  const scanTail = rows.length === inspectedRowCap ? rows.at(-1) : undefined
  const pageInfo = buildPageInfo(page, {
    hasNextPage: hasLookahead || scanTail !== undefined,
    getCursor: row => ({ id: row.id }),
  })
  // A lookahead stays reachable. A short or empty window resumes after its last inspected ID.
  if (!hasLookahead && scanTail) pageInfo.end_cursor = encodeCursor({ id: scanTail.id })
  return {
    results: page.map(({ id }) => ({ kind: 'email', intakeId: id })),
    page_info: pageInfo,
  }
}
