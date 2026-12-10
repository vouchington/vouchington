import { cp, mkdtempDisposable } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { vi } from 'vitest'
import { runViewSources } from '../data-stores/psql/migration-runner/views.mts'
import type { QueryExecutor } from '../data-stores/psql/types.mts'
import { buildUserViewsSql } from '../data-stores/psql/views/2025-01-01-view-users.mts'
import { rejectQuery } from './injected-failures.mts'
import {
  beforePartitionStatement,
  createOperatorPartitionRaceSchema,
} from './operator-partition-creation-race.mts'

export async function probeGeneratedViewRollback() {
  // The private schema isolates the view DDL from the shared public schema.
  const begin = await createOperatorPartitionRaceSchema(true)
  await using folder = await mkdtempDisposable(join(tmpdir(), 'voucha-view-retry-'))
  const dependencyFile = '2026-08-16-current-paid-memberships.sql'
  await cp(
    new URL(`../data-stores/psql/views/${dependencyFile}`, import.meta.url),
    join(folder.path, dependencyFile),
  )

  const privateView = 'CREATE OR REPLACE VIEW view_users_private'
  const failure = new Error('Injected private view failure')
  const beforeAttempts: string[][] = []
  const beforePrivateView: string[][] = []
  let injected = false

  await runViewSources(
    {
      folder: folder.path,
      logger: { error: vi.fn<() => void>(), log: vi.fn<() => void>() },
      writer: () => Promise.reject(new Error('View SQL must run in a transaction')),
      withTransaction: async execute => {
        await using tx = await begin()
        beforeAttempts.push(await readScopedViews(tx))
        const writer = rejectQuery(
          tx,
          statement => {
            if (injected || !statement.includes(privateView)) return false
            injected = true
            return true
          },
          failure,
        )
        const result = await execute(
          beforePartitionStatement(writer, privateView, async () => {
            beforePrivateView.push(await readScopedViews(tx))
          }),
        )
        await tx.commit()
        return result
      },
    },
    [{ name: '2025-01-01-view-users.mts', sql: buildUserViewsSql() }],
  )
  await using tx = await begin()
  const committedViews = await readScopedViews(tx)
  return { injected, beforeAttempts, beforePrivateView, committedViews }
}

async function readScopedViews(query: QueryExecutor) {
  const { rows } = await query<{ name: string }>(`/* readScopedViewNames */
    SELECT relname AS name FROM pg_class
    WHERE relnamespace = current_schema()::regnamespace AND relkind = 'v'
    ORDER BY relname`)
  return rows.map(row => row.name)
}
