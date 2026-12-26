import * as psql from '@data-stores/psql'
import { vi } from 'vitest'

/** Scope with using so the next test sees the real primary executor. */
export function captureEmptyWrites() {
  return vi
    .spyOn(psql, 'write')
    .mockResolvedValue({ rows: [], rowCount: 0, fields: [], command: 'SELECT', oid: 0 })
}

export function captureEmptyPage(rowCount = 0) {
  const record = vi.fn<(text: string, values?: readonly unknown[]) => void>()
  const query = (async (text: string, values?: readonly unknown[]) => {
    record(text, values)
    return { rows: [], rowCount }
  }) as unknown as psql.TransactionQuery
  return {
    query,
    calls: record.mock.calls,
    statements: () => record.mock.calls.map(([text]) => text),
  }
}
