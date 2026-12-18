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

  it('keeps each distinct compatibility probe on the same table across pages', async () => {
    const source = crypto.randomUUID()
    const destination = crypto.randomUUID()
    async function tablesByPosition(cursor: string | null) {
      // Position zero checks identities. The remaining positions each scan one reference table.
      return Promise.all(
        Array.from({ length: topicMergeCompatibilityProbeCount - 1 }, async (_, index) => {
          const { query, statements } = captureEmptyPage()
          await processTopicMergeCompatibilityPage(query, source, destination, index + 1, cursor, 1)
          const [statement] = statements()
          const table = statement?.match(/FROM (\w+) s\b/u)?.[1]
          expect(table).toBeDefined()
          expect(statement).toContain(`FROM ${table} d`)
          return table
        }),
      )
    }
    const first = await tablesByPosition(null)
    expect(new Set(first).size).toBe(first.length)
    expect(await tablesByPosition(crypto.randomUUID())).toEqual(first)
  })
})
