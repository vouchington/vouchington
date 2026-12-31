import {
  CreateNamespaceCommand,
  CreateTableBucketCommand,
  CreateTableCommand,
  S3TablesClient,
} from '@aws-sdk/client-s3tables'
import { CreateBucketCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3'
import { getS3Table, readS3TableMetadata, S3TablesCatalogClient } from '@modules/aws/s3tables'
import { randomUUID } from 'node:crypto'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createMissingAnalyticsTables } from './create-missing-tables.mts'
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

describe('createMissingAnalyticsTables', () => {
  afterEach(() => {
    vi.unstubAllEnvs()
    vi.restoreAllMocks()
  })

  it('does nothing without a table bucket', async () => {
    vi.stubEnv('ANALYTICS_TABLE_BUCKET_ARN', ' ')
    const send = vi.spyOn(S3TablesClient.prototype, 'send')

    await expect(createMissingAnalyticsTables()).resolves.toEqual({ status: 'not_configured' })
    expect(send).not.toHaveBeenCalled()
  })

  it('creates every table in an empty namespace, then changes nothing', async () => {
    const readTableMetadata = metadataReader(await createNamespace())

    await expect(createMissingAnalyticsTables({ readTableMetadata })).resolves.toEqual({
      status: 'ok',
      created: ANALYTICS_TABLES,
    })
    await expect(createMissingAnalyticsTables({ readTableMetadata })).resolves.toEqual({
      status: 'ok',
      created: [],
    })
  })

  it('succeeds in both of two runs that race, creating each table once', async () => {
    const readTableMetadata = metadataReader(await createNamespace())

    const outcomes = await Promise.all([
      createMissingAnalyticsTables({ readTableMetadata }),
      createMissingAnalyticsTables({ readTableMetadata }),
    ])

    const created = outcomes.flatMap(outcome => (outcome.status === 'ok' ? outcome.created : []))
    expect(created.toSorted()).toEqual(ANALYTICS_TABLES.toSorted())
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
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const readTableMetadata = metadataReader(tableBucketARN, {
      partitioned: false,
      dropColumn: 'queue',
    })

    await expect(createMissingAnalyticsTables({ readTableMetadata })).rejects.toThrow(
      'analytics.queue_workers: column queue is missing from the table',
    )
    expect(warn).toHaveBeenCalledWith('analytics.queue_workers has no event_date partition')
    expect(warn).toHaveBeenCalledWith(
      expect.stringContaining('analytics.queue_workers: column queue is missing from the table'),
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
