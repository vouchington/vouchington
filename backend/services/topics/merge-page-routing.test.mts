import { captureEmptyPage } from '@voucha/test-helpers/query-routing'
import { describe, expect, it } from 'vitest'
import {
  processTopicMergeCompatibilityPage,
  topicMergeCompatibilityProbeCount,
} from './merge-preflight-pages.mts'
import { topicMergeSubtypeCases } from '@voucha/test-helpers/topic-merge-subtype-positions'
import { deleteTopicMergeSourceSubtype } from './merge-reference-page-subtypes.mts'

describe('merge page routing', () => {
  const subtypes = topicMergeSubtypeCases()
  it.each(subtypes)('deletes the source subtype from $table', async ({ table, position }) => {
    const { query, calls } = captureEmptyPage()
    const sourceId = crypto.randomUUID()
    await deleteTopicMergeSourceSubtype(query, position, sourceId)
    expect(calls).toEqual([
      [expect.stringContaining(`DELETE FROM ${table} WHERE topic_id = $1::uuid`), [sourceId]],
    ])
  })

  it('skips the delete beyond the last subtype', async () => {
    const { query, calls } = captureEmptyPage()
    await deleteTopicMergeSourceSubtype(query, subtypes.length, crypto.randomUUID())
    expect(calls).toHaveLength(0)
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
