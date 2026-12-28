import { assertNever } from '@modules/utils/assert-never'
import { createHash } from 'node:crypto'
import createHttpError from 'http-errors'
import { isUUID } from '@modules/utils'
import { read, write } from '@data-stores/psql'
import { buildPageInfo, decodeScopedUuidCursor } from '@modules/pagination'
import sql, { type SQLStatement } from 'sql-template-strings'
import type { PageInfo } from '@voucha/types/pagination'
import { FLAG_COLUMNS_WITH_HOSTNAME, FLAG_SUMMARY_COLUMNS_WITH_HOSTNAME } from './flag-columns.mts'
import type { ReportIntegrityFlag } from './create-flag.mts'
import type { IntegrityFlagStatus } from '@ts-shared/utils/moderation-catalogs'
import { attachReportFlagEntityLabels } from './flag-entity-labels.mts'

export type GetReportIntegrityFlagsOptions = {
  status?: IntegrityFlagStatus
  ids?: readonly string[]
  after?: string
  limit?: number
}

export type GetReportIntegrityFlagsResult = {
  results: Array<
    ReportIntegrityFlag & {
      hostname: string | null
      entity_label: string
      reported_username: string | null
      resolver_username: string | null
      resolver_display_name: string | null
      resolver_is_deleted: boolean | null
    }
  >
  page_info: PageInfo
}

export async function getReportIntegrityFlagByIdFromPrimary(
  id: string,
): Promise<GetReportIntegrityFlagsResult['results'][number] | null> {
  const query = sql`/* getReportIntegrityFlagByIdFromPrimary */
    SELECT`
  query.append(FLAG_COLUMNS_WITH_HOSTNAME)
  query.append(sql`
    FROM report_integrity_flags
    WHERE id = ${id}
  `)
  const { rows } = await write(query)
  const flags = await attachReportFlagEntityLabels(
    rows as Array<ReportIntegrityFlag & { hostname: string | null }>,
    write,
  )
  return flags[0] ?? null
}

export async function getReportIntegrityFlags(
  options: GetReportIntegrityFlagsOptions = {},
): Promise<GetReportIntegrityFlagsResult> {
  const { status, after, limit = 25 } = options
  const clampedLimit = Math.min(Math.max(1, limit), 100)
  const ids = normalizeFlagIds(options.ids)
  const cursorScope = buildReportFlagCursorScope(status, ids)

  let afterId: string | undefined
  if (after) {
    const cursor = decodeScopedUuidCursor(after, cursorScope, 'Invalid cursor format')
    afterId = cursor.id
  }

  const query = sql`/* getReportIntegrityFlags */
    SELECT`
  query.append(FLAG_SUMMARY_COLUMNS_WITH_HOSTNAME)
  query.append(sql`
    FROM report_integrity_flags
    WHERE TRUE
  `)

  if (ids !== undefined) query.append(sql` AND id = ANY(${ids}::uuid[])`)

  query.append(flagStatusPredicate(status))

  if (afterId) {
    query.append(sql` AND id < ${afterId}`)
  }

  query.append(sql` ORDER BY id DESC LIMIT ${clampedLimit + 1}`)

  const { rows } = await read(query)
  const flags = rows as Array<ReportIntegrityFlag & { hostname: string | null }>
  const hasNextPage = flags.length > clampedLimit
  const results = await attachReportFlagEntityLabels(
    hasNextPage ? flags.slice(0, clampedLimit) : flags,
  )
  return {
    results,
    page_info: buildPageInfo(results, {
      hasNextPage,
      getCursor: flag => ({ id: flag.id, scope: cursorScope }),
    }),
  }
}

function buildReportFlagCursorScope(
  status: IntegrityFlagStatus | undefined,
  ids: readonly string[] | undefined,
): string {
  return JSON.stringify({
    resource: 'report-integrity-flags',
    status: status ?? 'all',
    ...(ids === undefined
      ? {}
      : { ids_sha256: createHash('sha256').update(JSON.stringify(ids)).digest('hex') }),
    order: 'id-desc',
  })
}

function normalizeFlagIds(ids: readonly string[] | undefined): string[] | undefined {
  if (ids === undefined) return undefined
  const message = 'ids must contain at most 100 valid UUIDs'
  if (!Array.isArray(ids) || ids.length > 100) throw createHttpError(422, message)
  const normalized = new Set<string>()
  for (const id of ids) {
    if (typeof id !== 'string' || !isUUID(id)) throw createHttpError(422, message)
    normalized.add(id.toLowerCase())
  }
  return [...normalized].toSorted()
}

function flagStatusPredicate(status: IntegrityFlagStatus | undefined): SQLStatement {
  switch (status) {
    case undefined:
      return sql``
    case 'pending':
      return sql` AND resolved_at IS NULL`
    case 'resolved':
      return sql` AND resolved_at IS NOT NULL`
    default:
      return assertNever(status, 'Unknown integrity flag status')
  }
}
