import { read } from '@data-stores/psql'
import { buildPageInfo, decodeUuidCursor, encodeCursor, isSimpleCursor } from '@modules/pagination'
import type { PageInfo } from '@voucha/types/pagination'
import assert from 'http-assert'
import sql from 'sql-template-strings'
import { observeSharedDbScope } from '@data-stores/psql/shared-db-scope-observer'
import { sharedDbCursorScope, sharedDbIdsScope } from '@vouchington/postgres/query-telemetry'
import {
  buildPendingCopyrightAgentDispatchesQuery,
  buildPendingFormScreeningDispatchesQuery,
  buildPendingCopyrightFormEffectDispatchesQuery,
} from './pending-agent-dispatches-query.mts'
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

type CopyrightAgentDispatchRow = {
  kind: CopyrightAgentDispatch['kind']
  id: string
}

/**
 * Durable source-of-truth sweep for post-commit enqueue failures and exhausted queue retries, paged
 * by the intake or submission ID within a stage. An email that staff already decided needs no
 * recommendation, so an email decided while intake was paused is not sent to the model after the
 * switch turns on.
 *
 * A form-screening page that reaches the inspection cap without a matching lookahead resumes
 * after the last inspected submission ID, even if the page has no dispatches. With a matching
 * lookahead, the next page resumes after the last returned submission ID to include the lookahead.
 */
export async function getPendingCopyrightAgentDispatches(options: {
  after?: string
  limit?: number
  ids?: readonly string[]
  kind: CopyrightAgentDispatch['kind']
}): Promise<CopyrightAgentDispatchPage> {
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
  if (options.kind === 'form-screening') {
    return getPendingFormScreeningDispatches(cursor?.id, options.ids, limit)
  }
  if (options.kind === 'form-effect') {
    return getPendingCopyrightFormEffectDispatches(limit, cursor?.id, options.ids)
  }
  const query = buildPendingCopyrightAgentDispatchesQuery()
  query.append(sql`\n    WHERE kind = ${options.kind}`)
  if (options.ids !== undefined) query.append(sql` AND id = ANY(${[...options.ids]}::uuid[])`)
  if (cursor) query.append(sql` AND id > ${cursor.id}`)
  query.append(sql`\n    ORDER BY id LIMIT ${limit + 1}`)
  const { rows } = await read<CopyrightAgentDispatchRow>(query)
  const page = rows.slice(0, limit)
  return {
    results: page.map(toCopyrightAgentDispatch),
    page_info: buildPageInfo(page, {
      hasNextPage: rows.length > limit,
      getCursor: row => ({ id: row.id }),
    }),
  }
}

async function getPendingFormScreeningDispatches(
  after: string | undefined,
  ids: readonly string[] | undefined,
  limit: number,
): Promise<CopyrightAgentDispatchPage> {
  const { rows } = await read<{
    id: string
    is_pending: boolean | null
    reached_scan_cap: boolean
  }>(buildPendingFormScreeningDispatchesQuery(after, ids, limit))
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
    results: page.map(({ id }) => ({ kind: 'form-screening', submissionId: id })),
    page_info: pageInfo,
  }
}

async function getPendingCopyrightFormEffectDispatches(
  limit: number,
  afterId: string | undefined,
  ids: readonly string[] | undefined,
): Promise<CopyrightAgentDispatchPage> {
  const inspectedRowCap = getCopyrightNoticesWorkLimit('agent_form_effect_inspected_row_cap')
  const { rows } = await read<{ id: string; eligible: boolean }>(
    buildPendingCopyrightFormEffectDispatchesQuery({
      afterId,
      ids,
      inspectedRowCap,
      hardMax: copyrightNoticesAdditionalMaxValues.agent_form_effect_inspected_row_cap,
    }),
  )
  const eligible = rows.filter(row => row.eligible)
  const page = eligible.slice(0, limit)
  const pageInfo = buildPageInfo(page, {
    hasNextPage: eligible.length > limit || rows.length === inspectedRowCap,
    getCursor: row => ({ id: row.id }),
  })
  const lastInspected = rows.at(-1)
  // A full inspection window can end with a skipped row, even on an empty page.
  if (eligible.length <= limit && rows.length === inspectedRowCap && lastInspected) {
    pageInfo.end_cursor = encodeCursor({ id: lastInspected.id })
  }
  return {
    results: page.map(({ id }) => ({ kind: 'form-effect', submissionId: id })),
    page_info: pageInfo,
  }
}

function toCopyrightAgentDispatch(row: CopyrightAgentDispatchRow): CopyrightAgentDispatch {
  if (row.kind === 'email') return { kind: 'email', intakeId: row.id }
  return { kind: row.kind, submissionId: row.id }
}
