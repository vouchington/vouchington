import {
  CreateNamespaceCommand,
  CreateTableBucketCommand,
  CreateTableCommand,
  S3TablesClient,
} from '@aws-sdk/client-s3tables'
import { CreateBucketCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3'
import { getS3Table, readS3TableMetadata, S3TablesCatalogClient } from '@modules/aws/s3tables'
import { IcebergCommitConflictError, type commitS3TableUpdate } from '@modules/aws/s3tables-iceberg'
import { randomUUID } from 'node:crypto'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { migrateAnalyticsTables } from './migrate-tables.mts'
import { ANALYTICS_TABLE_DEFINITIONS } from './table-definitions.mts'
import { buildIcebergTableMetadata } from './table-metadata.mts'
import { ANALYTICS_TABLES } from './tables.mts'

async function createNamespace(): Promise<string> {
  const { arn } = await S3TablesCatalogClient.send(
    new CreateTableBucketCommand({ name: `analytics-test-${randomUUID().slice(0, 18)}` }),
  )
  await S3TablesCatalogClient.send(
    new CreateNamespaceCommand({ tableBucketARN: arn, namespace: ['analytics'] }),
  )
  vi.stubEnv('ANALYTICS_TABLE_BUCKET_ARN', arn)
  return arn as string
}

// The emulator stores no objects in a table's warehouse, so the metadata file is supplied here: the
// one its definition would produce, unpartitioned or with a column dropped where a test says so.
function metadataReader(
  tableBucketARN: string,
  { partitioned = true, dropColumn }: { partitioned?: boolean; dropColumn?: string } = {},
) {
  return async (metadataLocation: string) => {
    const tables = await Promise.all(
      ANALYTICS_TABLES.map(async name => ({
        name,
        table: await getS3Table({ tableBucketARN, namespace: 'analytics', name }).catch(() => null),
      })),
    )
    const match = tables.find(({ table }) => table?.metadataLocation === metadataLocation)
    if (!match) throw new Error(`Unknown metadata location ${metadataLocation}`)
    const { schema, partitionSpec } = buildIcebergTableMetadata(
      ANALYTICS_TABLE_DEFINITIONS[match.name],
    ).iceberg
    return JSON.stringify({
      'table-uuid': `uuid-${match.name}`,
      'last-column-id': schema.fields.length,
      'current-schema-id': 0,
      schemas: [{ 'schema-id': 0, fields: schema.fields.filter(f => f.name !== dropColumn) }],
      'default-spec-id': 0,
      'partition-specs': [
        {
          'spec-id': 0,
          fields: partitioned
            ? partitionSpec.fields.map(f => ({
                'source-id': f.sourceId,
                transform: f.transform,
              }))
            : [],
        },
      ],
    })
  }
}

/** Deployed output: the logger writes one JSON line per record. */
const readLogged = ([line]: unknown[]) => JSON.parse(line as string) as Record<string, unknown>

const conflict = () =>
  new IcebergCommitConflictError({ table: 'pg_vote_drift', statusCode: 409, reason: 'stale' })

describe('migrateAnalyticsTables', () => {
  afterEach(() => {
    vi.unstubAllEnvs()
    vi.restoreAllMocks()
  })

  it('does nothing without a table bucket', async () => {
    vi.stubEnv('ANALYTICS_TABLE_BUCKET_ARN', ' ')
    const send = vi.spyOn(S3TablesClient.prototype, 'send')

    await expect(migrateAnalyticsTables()).resolves.toEqual({ status: 'not_configured' })
    expect(send).not.toHaveBeenCalled()
  })

  it('creates every table in an empty namespace, then changes nothing', async () => {
    const readTableMetadata = metadataReader(await createNamespace())

    await expect(migrateAnalyticsTables({ readTableMetadata })).resolves.toEqual({
      status: 'ok',
      created: ANALYTICS_TABLES,
      addedColumns: [],
    })
    await expect(migrateAnalyticsTables({ readTableMetadata })).resolves.toEqual({
      status: 'ok',
      created: [],
      addedColumns: [],
    })
  })

  it('succeeds in both of two runs that race, creating each table once', async () => {
    const readTableMetadata = metadataReader(await createNamespace())

    const outcomes = await Promise.all([
      migrateAnalyticsTables({ readTableMetadata }),
      migrateAnalyticsTables({ readTableMetadata }),
    ])

    const created = outcomes.flatMap(outcome => (outcome.status === 'ok' ? outcome.created : []))
    expect(created.toSorted()).toEqual(ANALYTICS_TABLES.toSorted())
  })

  it('adds a missing optional column, retrying after another writer wins', async () => {
    const tableBucketARN = await createNamespace()
    await migrateAnalyticsTables({ readTableMetadata: metadataReader(tableBucketARN) })
    const missing = metadataReader(tableBucketARN, { dropColumn: 'sample_entity_id' })
    const commitTableUpdate = vi
      .fn<typeof commitS3TableUpdate>()
      .mockRejectedValueOnce(conflict())
      .mockResolvedValue()

    await expect(
      migrateAnalyticsTables({ readTableMetadata: missing, commitTableUpdate }),
    ).resolves.toEqual({
      status: 'ok',
      created: [],
      addedColumns: ['analytics.pg_vote_drift.sample_entity_id'],
    })
    expect(commitTableUpdate).toHaveBeenCalledTimes(2)
    expect(commitTableUpdate).toHaveBeenLastCalledWith(
      expect.objectContaining({ tableBucketARN, namespace: 'analytics', name: 'pg_vote_drift' }),
    )
  })

  it('fails when every attempt to add a column conflicts', async () => {
    const tableBucketARN = await createNamespace()
    await migrateAnalyticsTables({ readTableMetadata: metadataReader(tableBucketARN) })
    vi.stubEnv('CI', '')
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const commitTableUpdate = vi.fn<typeof commitS3TableUpdate>().mockRejectedValue(conflict())

    await expect(
      migrateAnalyticsTables({
        readTableMetadata: metadataReader(tableBucketARN, { dropColumn: 'sample_entity_id' }),
        commitTableUpdate,
      }),
    ).rejects.toBeInstanceOf(IcebergCommitConflictError)
    expect(commitTableUpdate).toHaveBeenCalledTimes(3)
    expect(warn.mock.calls.map(readLogged)).toEqual([
      expect.objectContaining({
        event: 'analytics_columns_add_failed',
        table: 'analytics.pg_vote_drift',
        status: 409,
      }),
    ])
  })

  it('fails naming a drifted table after creating the missing ones, and logs no partition', async () => {
    const tableBucketARN = await createNamespace()
    await S3TablesCatalogClient.send(
      new CreateTableCommand({
        tableBucketARN,
        namespace: 'analytics',
        name: 'queue_workers',
        format: 'ICEBERG',
        metadata: { iceberg: { schema: { fields: [{ name: 'queue', type: 'string' }] } } },
      }),
    )
    vi.stubEnv('CI', '')
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const readTableMetadata = metadataReader(tableBucketARN, {
      partitioned: false,
      dropColumn: 'queue',
    })

    await expect(migrateAnalyticsTables({ readTableMetadata })).rejects.toThrow(
      'analytics.queue_workers: column queue is missing from the table',
    )
    expect(warn.mock.calls.map(readLogged)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          event: 'analytics_table_unpartitioned',
          table: 'analytics.queue_workers',
        }),
        expect.objectContaining({
          event: 'analytics_table_drift',
          differences: expect.arrayContaining([
            'analytics.queue_workers: column queue is missing from the table',
          ]),
        }),
      ]),
    )
    await expect(
      getS3Table({ tableBucketARN, namespace: 'analytics', name: 'pg_vote_drift' }),
    ).resolves.toMatchObject({ name: 'pg_vote_drift' })
  })
})

describe('readS3TableMetadata', () => {
  it('reads the object an s3:// metadata location names', async () => {
    const s3 = new S3Client({ region: 'us-west-2' })
    const bucket = `analytics-metadata-${randomUUID().slice(0, 18)}`
    await s3.send(
      new CreateBucketCommand({
        Bucket: bucket,
        CreateBucketConfiguration: { LocationConstraint: 'us-west-2' },
      }),
    )
    await s3.send(
      new PutObjectCommand({ Bucket: bucket, Key: 'metadata/v1.json', Body: '{"ok":true}' }),
    )

    await expect(readS3TableMetadata(`s3://${bucket}/metadata/v1.json`)).resolves.toBe(
      '{"ok":true}',
    )
  })
})
