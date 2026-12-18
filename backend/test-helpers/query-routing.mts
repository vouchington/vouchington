import * as psql from '@data-stores/psql'
import { vi } from 'vitest'

/** Scope with using so the next test sees the real primary executor. */
export function captureEmptyWrites() {
  return vi
    .spyOn(psql, 'write')
    .mockResolvedValue({ rows: [], rowCount: 0, fields: [], command: 'SELECT', oid: 0 })
}

export function captureEmptyPage() {
  const record = vi.fn<(text: string) => void>()
  const query = (async (text: string) => {
    record(text)
    return { rows: [], rowCount: 0 }
  }) as unknown as psql.TransactionQuery
  return { query, statements: () => record.mock.calls.map(([text]) => text) }
}
