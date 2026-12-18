import { captureEmptyPage } from '@voucha/test-helpers/query-routing'
import { describe, expect, it } from 'vitest'
import {
  processTopicMergeCompatibilityPage,
  topicMergeCompatibilityProbeCount,
} from './merge-preflight-pages.mts'
import { TOPIC_MERGE_SUBTYPE_TABLES } from './merge-reference-inventory.mts'
import { deleteTopicMergeSourceSubtype } from './merge-reference-page-subtypes.mts'

describe('merge page routing', () => {
  it.each(TOPIC_MERGE_SUBTYPE_TABLES)('deletes the source subtype from %s', async table => {
    const { query, statements } = captureEmptyPage()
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
          const { query, statements } = captureEmptyPage()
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
