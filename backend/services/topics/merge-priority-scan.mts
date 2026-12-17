import type { TransactionQuery } from '@data-stores/psql'

export type IncidentRow = {
  page_key: string
  row_key: string
  topic_ids: (string | null)[]
}

export type IncidentScan = (
  query: TransactionQuery,
  participants: readonly string[],
  page: string | null,
  row: string | null,
  limit: number,
) => Promise<{ rows: IncidentRow[] }>
