import { read, type QueryExecutor } from '@data-stores/psql'
import { attachIntegrityLabelRows } from './attach-label-rows.mts'
import { flagLabelQuery } from './flag-label-query.mts'

type FlagIdentity = { id: string; flag_type: string }

type FlagLabelRow = {
  id: string
  entity_label: string
  resolver_username: string | null
  resolver_display_name: string | null
  resolver_is_deleted: boolean | null
  reported_username: string | null
}

export type ReportFlagLabels = Pick<
  FlagLabelRow,
  | 'entity_label'
  | 'resolver_username'
  | 'resolver_display_name'
  | 'resolver_is_deleted'
  | 'reported_username'
>

export function attachReportIntegrityFlagLabels<T extends FlagIdentity>(
  flags: T[],
  query: QueryExecutor = read,
): Promise<Array<T & ReportFlagLabels>> {
  return attachIntegrityLabelRows<T, FlagLabelRow, ReportFlagLabels>(
    flags,
    flagLabelQuery,
    (fact, flag) => ({
      entity_label: fact?.entity_label ?? flag.flag_type,
      resolver_username: fact?.resolver_username ?? null,
      resolver_display_name: fact?.resolver_display_name ?? null,
      resolver_is_deleted: fact?.resolver_is_deleted ?? null,
      reported_username: fact?.reported_username ?? null,
    }),
    query,
  )
}
