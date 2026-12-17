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

    function targeting(...fragments: string[]) {
      return new Proxy(transaction, {
        apply(target, receiver, args: Parameters<TransactionQuery>) {
          const input = args[0]
          const statement = typeof input === 'string' ? input : input.text
          for (const fragment of fragments)
            expect(statement.replaceAll(/\s+/g, ' ')).toContain(fragment)
          return Reflect.apply(target, receiver, args)
        },
      })
    }

    expect(sql.sources).toHaveLength(relationReferences[table].length)
    for (const [index, column] of relationReferences[table].entries()) {
      const scan = sql.sources[index]!
      const result = await scan(targeting(`FROM ${table} WHERE ${column} =`), [subject, null, 1])
      expect(result.rows).toEqual([])
    }
    const probes = [
      () => sql.companions(targeting(`FROM ${table} `), [[0], [subject], [id]]),
      () => sql.parents(targeting(`FROM ${work} `), [operation]),
      () => sql.effects(targeting(`FROM ${work} `), [operation]),
      () => sql.deleteLosers(targeting(`DELETE FROM ${table} `), [[subject], [id]]),
      () => sql.deleteSelf(targeting(`DELETE FROM ${table} `), [subject, id]),
      () => sql.deleteAnchor(targeting(`DELETE FROM ${table} `), [subject, id]),
      () =>
        sql.createParent(targeting(`INSERT INTO ${table} `, `UPDATE ${work} `), [
          operation,
          subject,
          id,
          subject,
          destination,
        ]),
      () => sql.resetMetrics(targeting(`UPDATE ${table} `, `FROM ${work} `), [operation]),
      () =>
        sql.settleVotes(targeting(`UPDATE ${table}__votes `, `JOIN ${owners} `), [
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
      () =>
        sql.applyMetrics(targeting(`UPDATE ${table} `, `DELETE FROM ${owners} `), [
          operation,
          null,
          1,
          destination,
          id,
        ]),
      () => sql.cleanup(targeting(`DELETE FROM ${work} `), [operation]),
    ]
    for (const probe of probes) expect((await probe()).rowCount).toBe(0)
  })
})
