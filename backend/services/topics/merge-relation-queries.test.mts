import { entityRelationMetadatum } from '@voucha/types/entities/entity-relations-metadata'
import { topicMergeRelationScratchNames } from '@voucha/types/entities/topic-merge-relation-scratch'
import { randomUUID } from 'node:crypto'
import type { TransactionQuery } from '@data-stores/psql'
import { beginTransaction } from '@voucha/test-helpers'
import { describe, expect, it } from 'vitest'
import { relationElectionTables, relationReferences } from './merge-relations.mts'
import {
  topicMergeRelationWorkTables,
  type TopicMergeRelationTable,
} from './merge-relation-page-types.mts'
import { relationQueries } from './merge-relation-queries.mts'

const elected = (Object.keys(relationReferences) as TopicMergeRelationTable[]).filter(table =>
  relationElectionTables.has(table),
)

describe('elected relation merge queries', () => {
  it('pairs every elected relation with its generated scratch tables', () => {
    const expected = elected.map(table => {
      const metadata = entityRelationMetadatum.find(item => item.table_name === table)!
      const { mappings, owners } = topicMergeRelationScratchNames(metadata)
      const columns: readonly string[] = relationReferences[table]
      const endpoint =
        columns.length === 2 ? 'both' : columns.includes('subject_id') ? 'subject' : 'object'
      return { work: mappings, owners, endpoint }
    })
    expect(elected.map(table => topicMergeRelationWorkTables(table))).toEqual(expected)
  })

  // Execute against absent keys so Postgres checks every statement without creating a merge.
  // Checking the identifiers also catches a valid query copied from a different family.
  it.each(elected)('routes merge SQL to the source and mapping tables for %s', async table => {
    await using transaction = await beginTransaction()
    const { work } = topicMergeRelationWorkTables(table)
    const sql = relationQueries[work]
    const operation = randomUUID()
    const subject = randomUUID()

    function targeting(...identifiers: string[]) {
      return new Proxy(transaction, {
        apply(target, receiver, args: Parameters<TransactionQuery>) {
          const input = args[0]
          const statement = typeof input === 'string' ? input : input.text
          const words = statement.split(/\s+/)
          for (const identifier of identifiers) expect(words).toContain(identifier)
          return Reflect.apply(target, receiver, args)
        },
      })
    }

    expect(sql.sources).toHaveLength(relationReferences[table].length)
    for (const [index, column] of relationReferences[table].entries()) {
      const scan = sql.sources[index]!
      const result = await scan(targeting(table, column), [subject, null, 1])
      expect(result.rows).toEqual([])
    }
    for (const probe of [sql.parents, sql.effects, sql.cleanup]) {
      const result = await probe(targeting(work), [operation])
      expect(result.rowCount).toBe(0)
    }
  })
})
