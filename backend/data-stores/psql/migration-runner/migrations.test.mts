import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

import type pg from 'pg'
import { describe, expect, it, vi } from 'vitest'

import type { QueryExecutor, QueryInput } from '../types.mts'
import { readCanonicalConfigDrivenGenerator } from './config-driven-generators.mts'
import { runConfigDriven } from './migrations.mts'
import { getFilesFromFolder, readMigrationFile, splitSqlStatements } from '@vouchington/postgres'
import { stringFromUnknown } from '@ts-shared/utils/string-from-unknown'

describe('runConfigDriven', () => {
  it('rejects an unregistered canonical generator before loading it', async () => {
    await expect(readCanonicalConfigDrivenGenerator('unregistered-generator.mts')).rejects.toThrow(
      'Unregistered config-driven generator: unregistered-generator.mts',
    )
  })

  it('runs canonical generators in filename order with unchanged SQL statements', async () => {
    const rootDir = fileURLToPath(new URL('..', import.meta.url))
    const folder = join(rootDir, 'config-driven')
    const files = getFilesFromFolder(folder)
    const onWrite = vi.fn<(sql: string) => void>()
    const log = vi.fn<(...args: unknown[]) => void>()

    await runConfigDriven(rootDir, {
      writer: makeWriter(onWrite),
      logger: {
        error: () => {},
        log,
      },
    })

    const expectedStatements: string[] = []
    for (const file of files) {
      expectedStatements.push(...splitSqlStatements(await readMigrationFile(folder, file)))
    }
    const statementPrefix = '/* runConfigDrivenStatements */ '
    const statements = onWrite.mock.calls
      .map(([sql]) => sql)
      .filter(write => write.startsWith(statementPrefix))
      .map(write => write.slice(statementPrefix.length))

    expect(log.mock.calls).toEqual(
      files.map(file => ['Config-driven migration %s complete!', file]),
    )
    expect(statements).toEqual(expectedStatements)
  })
})

function makeWriter(onWrite: (sql: string) => void): QueryExecutor {
  return (input: QueryInput): Promise<pg.QueryResult> => {
    const sql = stringFromUnknown(input)
    onWrite(sql)
    return Promise.resolve({
      command: '',
      fields: [],
      oid: 0,
      rowCount: null,
      rows: [],
    })
  }
}
