import {
  CreateNamespaceCommand,
  CreateTableBucketCommand,
  ListTablesCommand,
} from '@aws-sdk/client-s3tables'
import { ANALYTICS_TABLES } from '@data-stores/analytics/tables'
import { S3TablesCatalogClient } from '@modules/aws/s3tables'
import { randomUUID } from 'node:crypto'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { runMigrationTask } from './run-migration-task.mts'

async function createNamespace(): Promise<string> {
  const { arn } = await S3TablesCatalogClient.send(
    new CreateTableBucketCommand({ name: `migration-task-${randomUUID().slice(0, 18)}` }),
  )
  await S3TablesCatalogClient.send(
    new CreateNamespaceCommand({ tableBucketARN: arn, namespace: ['analytics'] }),
  )
  return arn as string
}

async function tableNames(tableBucketARN: string): Promise<string[]> {
  const { tables = [] } = await S3TablesCatalogClient.send(
    new ListTablesCommand({ tableBucketARN, namespace: 'analytics' }),
  )
  return tables.map(table => table.name as string).toSorted()
}

// `process.exit` ends the process, so this one throws: nothing after the call may run.
function processExit(code?: number | string | null): never {
  throw new Error(`process exited with ${code}`)
}

const logger = { error: vi.fn<() => void>(), log: vi.fn<() => void>() }

describe('runMigrationTask', () => {
  afterEach(() => {
    vi.unstubAllEnvs()
    vi.restoreAllMocks()
  })

  it('creates the analytics tables after the migrations and before the process exits', async () => {
    const tableBucketARN = await createNamespace()
    vi.stubEnv('ANALYTICS_TABLE_BUCKET_ARN', tableBucketARN)
    vi.spyOn(console, 'info').mockImplementation(() => {})
    let tablesDuringApply: string[] | undefined
    const apply = async () => {
      tablesDuringApply = await tableNames(tableBucketARN)
    }

    await expect(runMigrationTask({ apply, exit: processExit, logger })).rejects.toThrow(
      'process exited with 0',
    )

    expect(tablesDuringApply).toEqual([])
    await expect(tableNames(tableBucketARN)).resolves.toEqual(ANALYTICS_TABLES.toSorted())
  })

  it('creates no table when the migrations fail', async () => {
    const tableBucketARN = await createNamespace()
    vi.stubEnv('ANALYTICS_TABLE_BUCKET_ARN', tableBucketARN)
    const apply = vi.fn<() => Promise<void>>().mockRejectedValue(new Error('DDL failed'))

    await expect(runMigrationTask({ apply, exit: processExit, logger })).rejects.toThrow(
      'process exited with 1',
    )

    await expect(tableNames(tableBucketARN)).resolves.toEqual([])
  })

  it('exits 1, never 0, and keeps the cause when the analytics step fails', async () => {
    const tableBucketARN = await createNamespace()
    vi.stubEnv('ANALYTICS_TABLE_BUCKET_ARN', `${tableBucketARN}-missing`)
    vi.stubEnv('NODE_ENV', 'development')
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
    const apply = vi.fn<() => Promise<void>>().mockResolvedValue()
    const exit = vi.fn<typeof processExit>(processExit)

    await expect(runMigrationTask({ apply, exit, logger })).rejects.toThrow('process exited with 1')

    expect(exit).toHaveBeenCalledExactlyOnceWith(1)
    expect(consoleError).toHaveBeenCalledExactlyOnceWith(
      'Error reported',
      expect.objectContaining({
        message: 'PostgreSQL migrations completed, but the step that runs after them failed.',
        cause: expect.objectContaining({ name: 'NotFoundException' }),
      }),
      { event: 'error_reported' },
    )
  })
})
