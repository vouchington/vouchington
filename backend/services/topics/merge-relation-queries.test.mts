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
  // Execute against absent keys so Postgres checks every statement without creating a merge.
  // Checking the identifiers also catches a valid query copied from a different family.
  it.each(elected)('routes merge SQL to the parent and scratch tables for %s', async table => {
    await using transaction = await beginTransaction()
    const { work, owners } = topicMergeRelationWorkTables(table)
    const sql = relationQueries[work]
    const operation = randomUUID()
    const subject = randomUUID()
    const id = randomUUID()
    const destination = randomUUID()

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
    const probes = [
      () => sql.companions(targeting(table), [[0], [subject], [id]]),
      () => sql.parents(targeting(work), [operation]),
      () => sql.effects(targeting(work), [operation]),
      () => sql.deleteLosers(targeting(table), [[subject], [id]]),
      () => sql.deleteSelf(targeting(table), [subject, id]),
      () => sql.deleteAnchor(targeting(table), [subject, id]),
      () =>
        sql.createParent(targeting(table, work), [operation, subject, id, subject, destination]),
      () => sql.resetMetrics(targeting(table, work), [operation]),
      () =>
        sql.settleVotes(targeting(`${table}__votes`, owners), [
          operation,
          id,
          subject,
          null,
          1,
          1,
          id,
          false,
          destination,
        ]),
      () => sql.applyMetrics(targeting(table, owners), [operation, null, 1, destination, id]),
      () => sql.cleanup(targeting(work), [operation]),
    ]
    for (const probe of probes) expect((await probe()).rowCount).toBe(0)
  })
})
