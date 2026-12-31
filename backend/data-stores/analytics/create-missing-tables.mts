import { createS3Table, getS3Table, listS3Tables, readS3TableMetadata } from '@modules/aws/s3tables'
import { ANALYTICS_ATHENA_DATABASE } from './athena-query.mts'
import { ANALYTICS_TABLE_DEFINITIONS } from './table-definitions.mts'
import { buildIcebergTableMetadata, findAnalyticsTableDrift } from './table-metadata.mts'
import { ANALYTICS_TABLES, type AnalyticsTableName } from './tables.mts'

type CreateMissingAnalyticsTablesOutcome =
  /** `ANALYTICS_TABLE_BUCKET_ARN` is unset; no AWS call was made. */
  { status: 'not_configured' } | { status: 'ok'; created: AnalyticsTableName[] }

/**
 * Creates the analytics tables that are missing from the table bucket, partitioned by day. An
 * existing table is only compared: a column difference throws after every table is processed, and a
 * missing partition is logged. Nothing is ever altered or dropped. Safe to run again and while
 * another run is in progress. Run it from the deploy migration task only.
 */
export async function createMissingAnalyticsTables({
  readTableMetadata = readS3TableMetadata,
}: {
  readTableMetadata?: (metadataLocation: string) => Promise<string>
} = {}): Promise<CreateMissingAnalyticsTablesOutcome> {
  const tableBucketARN = process.env.ANALYTICS_TABLE_BUCKET_ARN?.trim()
  if (!tableBucketARN) return { status: 'not_configured' }

  const table = { tableBucketARN, namespace: ANALYTICS_ATHENA_DATABASE }
  const existing = await listTableNames(table)
  const created: AnalyticsTableName[] = []
  const failures: string[] = []

  for (const name of ANALYTICS_TABLES) {
    const definition = ANALYTICS_TABLE_DEFINITIONS[name]
    if (!existing.has(name)) {
      try {
        // eslint-disable-next-line no-await-in-loop -- S3 Tables creates one table per call.
        await createS3Table({
          ...table,
          name,
          format: 'ICEBERG',
          metadata: buildIcebergTableMetadata(definition),
        })
        created.push(name)
        continue
      } catch (err) {
        // Another run created it first; compare it like any other existing table.
        if (!(err instanceof Error && err.name === 'ConflictException')) throw err
      }
    }

    // eslint-disable-next-line no-await-in-loop -- one deploy-time read per table, under rate limits.
    const { metadataLocation } = await getS3Table({ ...table, name })
    const label = `${ANALYTICS_ATHENA_DATABASE}.${name}`
    if (!metadataLocation) {
      failures.push(`${label} has no Iceberg metadata`)
      continue
    }
    // eslint-disable-next-line no-await-in-loop -- one deploy-time read per table, under rate limits.
    const metadataJson = await readTableMetadata(metadataLocation)
    const { differences, partitioned } = findAnalyticsTableDrift(definition, metadataJson)
    failures.push(...differences.map(difference => `${label}: ${difference}`))
    if (!partitioned) console.warn(`${label} has no event_date partition`)
  }

  if (failures.length > 0) {
    const report = `Analytics tables differ from their definitions:\n${failures.join('\n')}`
    // Production console output drops error messages, and this names only tables and columns.
    console.warn(report)
    throw new Error(report)
  }
  return { status: 'ok', created }
}

async function listTableNames(input: {
  tableBucketARN: string
  namespace: string
}): Promise<Set<string>> {
  const names = new Set<string>()
  let continuationToken: string | undefined
  do {
    // eslint-disable-next-line no-await-in-loop -- each page needs the previous page's token.
    const page = await listS3Tables({ ...input, continuationToken })
    for (const { name } of page.tables ?? []) if (name) names.add(name)
    continuationToken = page.continuationToken
  } while (continuationToken)
  return names
}
