import { assertNever } from '@modules/utils/assert-never'
import { buildPageInfo, decodeUuidCursor, isSimpleCursor } from '@modules/pagination'
import type { PageInfo } from '@voucha/types/pagination'
import assert from 'http-assert'
import sql, { type SQLStatement } from 'sql-template-strings'
import {
  observeSharedDbScope,
  type SharedDbScopeOperation,
} from '@data-stores/psql/shared-db-scope-observer'
import { sharedDbCursorScope, sharedDbIdsScope } from '@vouchington/postgres/query-telemetry'

/** One UUID-keyset page of the immutable IDs a copyright reconcile sweep acts on. */
export type CopyrightSweepIdPage = {
  results: string[]
  page_info: PageInfo
}

export type CopyrightSweepPageOptions = {
  after?: string
  limit?: number
  /** When set, the page is only these ids. Production sweeps omit it. */
  ids?: readonly string[]
}

/** Validates a sweep page request. Callers fetch `limit + 1` rows after `afterId`. */
export function parseCopyrightSweepPageOptions(
  options: CopyrightSweepPageOptions,
  cursorMessage: string,
): { limit: number; afterId: string | null } {
  const limit = options.limit ?? 100
  assert(
    Number.isInteger(limit) && limit > 0 && limit <= 100,
    422,
    'limit must be between 1 and 100',
  )
  const afterId = options.after
    ? decodeUuidCursor(options.after, isSimpleCursor, cursorMessage).id
    : null
  return { limit, afterId }
}

export type CopyrightSweepIdColumn =
  | 'enforcementAssessment'
  | 'formReviewIntake'
  | 'restorationDeadline'
  | 'rowId'

type SweepIdQuery = (statement: SQLStatement) => Promise<{ rows: Array<{ id: string }> }>

/** Runs one keyset page. Callers supply the SELECT/WHERE; the keyset tail stays here. */
export async function queryCopyrightSweepIdPage(
  options: CopyrightSweepPageOptions,
  cursorMessage: string,
  operation: SharedDbScopeOperation,
  column: CopyrightSweepIdColumn,
  selectWhere: SQLStatement,
  query: SweepIdQuery,
): Promise<CopyrightSweepIdPage> {
  if (options.ids?.length === 0) return toCopyrightSweepIdPage([], options.limit ?? 100)
  const parsed = parseCopyrightSweepPageOptions(options, cursorMessage)
  if (options.ids) {
    observeSharedDbScope(operation, sharedDbIdsScope(options.ids))
    selectWhere.append(copyrightSweepIds(column, options.ids))
  } else {
    observeSharedDbScope(operation, sharedDbCursorScope(parsed.afterId))
  }
  selectWhere.append(copyrightSweepKeyset(column, parsed.afterId, parsed.limit))
  const { rows } = await query(selectWhere)
  return toCopyrightSweepIdPage(rows, parsed.limit)
}

function copyrightSweepIds(column: CopyrightSweepIdColumn, ids: readonly string[]): SQLStatement {
  switch (column) {
    case 'enforcementAssessment':
      return sql` AND assessment.id = ANY(${ids}::uuid[])`
    case 'formReviewIntake':
      return sql` AND review.copyright_notice_form_intake_id = ANY(${ids}::uuid[])`
    case 'restorationDeadline':
      return sql` AND deadline.id = ANY(${ids}::uuid[])`
    case 'rowId':
      return sql` AND id = ANY(${ids}::uuid[])`
    default:
      return assertNever(column, 'Unknown copyright sweep id column')
  }
}

function copyrightSweepKeyset(
  column: CopyrightSweepIdColumn,
  afterId: string | null,
  limit: number,
): SQLStatement {
  switch (column) {
    case 'enforcementAssessment':
      return afterId
        ? sql`\n      AND assessment.id > ${afterId}\n    ORDER BY assessment.id LIMIT ${limit + 1}`
        : sql`\n    ORDER BY assessment.id LIMIT ${limit + 1}`
    case 'formReviewIntake':
      return afterId
        ? sql`\n      AND review.copyright_notice_form_intake_id > ${afterId}\n    ORDER BY review.copyright_notice_form_intake_id LIMIT ${limit + 1}`
        : sql`\n    ORDER BY review.copyright_notice_form_intake_id LIMIT ${limit + 1}`
    case 'restorationDeadline':
      return afterId
        ? sql`\n      AND deadline.id > ${afterId}\n    ORDER BY deadline.id LIMIT ${limit + 1}`
        : sql`\n    ORDER BY deadline.id LIMIT ${limit + 1}`
    case 'rowId':
      return afterId
        ? sql`\n      AND id > ${afterId}\n    ORDER BY id LIMIT ${limit + 1}`
        : sql`\n    ORDER BY id LIMIT ${limit + 1}`
    default:
      return assertNever(column, 'Unknown copyright sweep id column')
  }
}

export function toCopyrightSweepIdPage(
  rows: ReadonlyArray<{ id: string }>,
  limit: number,
): CopyrightSweepIdPage {
  const page = rows.slice(0, limit)
  return {
    results: page.map(row => row.id),
    page_info: buildPageInfo(page, {
      hasNextPage: rows.length > limit,
      getCursor: row => ({ id: row.id }),
    }),
  }
}
