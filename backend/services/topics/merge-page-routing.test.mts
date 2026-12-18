import type { TransactionQuery } from '@data-stores/psql'
import { describe, expect, it, vi } from 'vitest'
import {
  processTopicMergeCompatibilityPage,
  topicMergeCompatibilityProbeCount,
} from './merge-preflight-pages.mts'
import { TOPIC_MERGE_SUBTYPE_TABLES } from './merge-reference-inventory.mts'
import { deleteTopicMergeSourceSubtype } from './merge-reference-page-subtypes.mts'

function capturePage() {
  const record = vi.fn<(text: string) => void>()
  const query = (async (text: string) => {
    record(text)
    return { rows: [], rowCount: 0 }
  }) as unknown as TransactionQuery
  return { query, statements: () => record.mock.calls.map(([text]) => text) }
}

describe('merge page routing', () => {
  it.each(TOPIC_MERGE_SUBTYPE_TABLES)('deletes the source subtype from %s', async table => {
    const { query, statements } = capturePage()
    await deleteTopicMergeSourceSubtype(
      query,
      TOPIC_MERGE_SUBTYPE_TABLES.indexOf(table),
      crypto.randomUUID(),
    )
    expect(statements()).toEqual([expect.stringContaining(`DELETE FROM ${table} `)])
  })

  it.each([null, crypto.randomUUID()])(
    'uses a distinct reference table per compatibility probe with cursor %s',
    async cursor => {
      // Position zero checks identities. Each remaining position owns one source and collision scan.
      const tables = await Promise.all(
        Array.from({ length: topicMergeCompatibilityProbeCount - 1 }, async (_, index) => {
          const { query, statements } = capturePage()
          await processTopicMergeCompatibilityPage(
            query,
            crypto.randomUUID(),
            crypto.randomUUID(),
            index + 1,
            cursor,
            1,
          )
          const table = statements()[0]?.match(/FROM (\w+) s\b/u)?.[1]
          expect(table).toBeDefined()
          expect(statements()[0]).toContain(`FROM ${table} d`)
          return table
        }),
      )
      expect(new Set(tables).size).toBe(tables.length)
    },
  )
})
