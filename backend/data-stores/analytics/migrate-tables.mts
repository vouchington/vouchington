import { createS3Table, getS3Table, listS3Tables, readS3TableMetadata } from '@modules/aws/s3tables'
import {
  commitS3TableUpdate,
  IcebergCommitConflictError,
  IcebergCommitError,
} from '@modules/aws/s3tables-iceberg'
import { logger } from '@ts-shared/utils/logger'
import { ANALYTICS_ATHENA_DATABASE } from './athena-query.mts'
import { ANALYTICS_TABLE_DEFINITIONS } from './table-definitions.mts'
import {
  buildAddColumnsCommit,
  buildIcebergTableMetadata,
  findAnalyticsTableDrift,
} from './table-metadata.mts'
import { ANALYTICS_TABLES, type AnalyticsTableName } from './tables.mts'

/** Another writer can win the commit, so each retry starts from the metadata it left. */
const MAX_ADD_COLUMNS_ATTEMPTS = 3

type MigrateAnalyticsTablesOutcome =
  /** `ANALYTICS_TABLE_BUCKET_ARN` is unset; no AWS call was made. */
  | { status: 'not_configured' }
  | { status: 'ok'; created: AnalyticsTableName[]; addedColumns: string[] }

interface MigrateAnalyticsTablesDependencies {
  readTableMetadata: (metadataLocation: string) => Promise<string>
  commitTableUpdate: typeof commitS3TableUpdate
}

/**
 * Creates the analytics tables that are missing from the table bucket, partitioned by day, and adds
 * the optional columns an existing table lacks. A table with any other column difference is left
 * unchanged and reported in an error after every table is processed; a missing partition is logged.
 * No table, column or row is ever dropped. Safe to run again and while another run is in progress.
 * Run it from the deploy migration task only.
 */
export async function migrateAnalyticsTables({
  readTableMetadata = readS3TableMetadata,
  commitTableUpdate = commitS3TableUpdate,
}: Partial<MigrateAnalyticsTablesDependencies> = {}): Promise<MigrateAnalyticsTablesOutcome> {
  const tableBucketARN = process.env.ANALYTICS_TABLE_BUCKET_ARN?.trim()
  if (!tableBucketARN) return { status: 'not_configured' }

  const table = { tableBucketARN, namespace: ANALYTICS_ATHENA_DATABASE }
  const existing = await listTableNames(table)
  const created: AnalyticsTableName[] = []
  const addedColumns: string[] = []
  const failures: string[] = []

  for (const name of ANALYTICS_TABLES) {
    if (!existing.has(name)) {
      try {
        // eslint-disable-next-line no-await-in-loop -- S3 Tables creates one table per call.
        await createS3Table({
          ...table,
          name,
          format: 'ICEBERG',
          metadata: buildIcebergTableMetadata(ANALYTICS_TABLE_DEFINITIONS[name]),
        })
        created.push(name)
        continue
      } catch (err) {
        // Another run created it first; compare it like any other existing table.
        if (!(err instanceof Error && err.name === 'ConflictException')) throw err
      }
    }

    // eslint-disable-next-line no-await-in-loop -- one deploy-time table at a time, under rate limits.
    const result = await migrateExistingTable(
      { ...table, name },
      { readTableMetadata, commitTableUpdate },
    )
    addedColumns.push(...result.addedColumns)
    failures.push(...result.failures)
  }

  if (failures.length > 0) {
    const report = `Analytics tables differ from their definitions:\n${failures.join('\n')}`
    // Deployed error reports drop error messages, and these name only tables and columns.
    logger.warn('Analytics tables differ from their definitions', {
      event: 'analytics_table_drift',
      differences: failures,
    })
    throw new Error(report)
  }
  return { status: 'ok', created, addedColumns }
}

async function migrateExistingTable(
  table: { tableBucketARN: string; namespace: string; name: AnalyticsTableName },
  { readTableMetadata, commitTableUpdate }: MigrateAnalyticsTablesDependencies,
): Promise<{ addedColumns: string[]; failures: string[] }> {
  const label = `${table.namespace}.${table.name}`
  for (let attempt = 1; ; attempt++) {
    // eslint-disable-next-line no-await-in-loop -- a retry must read what the winning commit wrote.
    const { metadataLocation } = await getS3Table(table)
    if (!metadataLocation) {
      return { addedColumns: [], failures: [`${label} has no Iceberg metadata`] }
    }
    // eslint-disable-next-line no-await-in-loop -- a retry must read what the winning commit wrote.
    const metadataJson = await readTableMetadata(metadataLocation)
    const { differences, addableColumns, partitioned } = findAnalyticsTableDrift(
      ANALYTICS_TABLE_DEFINITIONS[table.name],
      metadataJson,
    )
    if (!partitioned && attempt === 1) {
      logger.warn('Analytics table has no event_date partition', {
        event: 'analytics_table_unpartitioned',
        table: label,
      })
    }
    // A missing column beside an unexpected one can be a rename, so neither is touched.
    if (differences.length > 0) {
      const missing = addableColumns.map(({ name }) => `column ${name} is missing from the table`)
      return {
        addedColumns: [],
        failures: [...differences, ...missing].map(difference => `${label}: ${difference}`),
      }
    }
    if (addableColumns.length === 0) return { addedColumns: [], failures: [] }

    try {
      // eslint-disable-next-line no-await-in-loop -- attempts are sequential by design.
      await commitTableUpdate({
        ...table,
        commit: buildAddColumnsCommit(addableColumns, metadataJson),
      })
      return { addedColumns: addableColumns.map(({ name }) => `${label}.${name}`), failures: [] }
    } catch (err) {
      if (err instanceof IcebergCommitConflictError && attempt < MAX_ADD_COLUMNS_ATTEMPTS) continue
      // Deployed error reports drop error messages and the table, so name the table here.
      if (err instanceof IcebergCommitError) {
        logger.warn('Adding analytics columns failed', {
          event: 'analytics_columns_add_failed',
          table: label,
          status: err.statusCode,
        })
      }
      throw err
    }
  }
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
