import type { IcebergTableCommit } from '@modules/aws/s3tables-iceberg'
import type { AnalyticsColumn, AnalyticsTableDefinition } from './table-columns.mts'

const PARTITION_COLUMN = 'event_date'

export interface AnalyticsTableDrift {
  /** Column differences that need a person; empty when adding columns is enough. */
  differences: string[]
  /** Optional columns the table lacks, which can be added without touching its rows. */
  addableColumns: AnalyticsColumn[]
  partitioned: boolean
}

interface IcebergSchema {
  'schema-id': number
  fields: Array<{ id: number; name: string; type: unknown; required: boolean }>
}

interface IcebergMetadataFile {
  'table-uuid': string
  'last-column-id': number
  'current-schema-id': number
  schemas: IcebergSchema[]
  'default-spec-id': number
  'partition-specs': Array<{
    'spec-id': number
    fields: Array<{ 'source-id': number; transform: string }>
  }>
}

/** The `metadata` of an S3 Tables `CreateTable` call, partitioned by day. */
export function buildIcebergTableMetadata({ columns }: AnalyticsTableDefinition) {
  const fields = columns.map(({ name, type, required }, index) => ({
    id: index + 1,
    name,
    type,
    required,
  }))
  const sourceId = fields.find(field => field.name === PARTITION_COLUMN)?.id
  if (sourceId === undefined) throw new Error(`Analytics tables need a ${PARTITION_COLUMN} column`)
  return {
    iceberg: {
      schema: { fields },
      partitionSpec: {
        fields: [{ sourceId, transform: 'identity', name: `${PARTITION_COLUMN}_part` }],
      },
    },
  }
}

/** Compares an existing table's Iceberg metadata file with its definition. */
export function findAnalyticsTableDrift(
  { columns }: AnalyticsTableDefinition,
  metadataJson: string,
): AnalyticsTableDrift {
  const metadata = JSON.parse(metadataJson) as IcebergMetadataFile
  const schema = currentSchema(metadata)
  const spec = metadata['partition-specs'].find(s => s['spec-id'] === metadata['default-spec-id'])
  const existing = new Map(schema.fields.map(field => [field.name, field]))
  const partitionSourceId = existing.get(PARTITION_COLUMN)?.id

  const defined = new Set<string>(columns.map(column => column.name))
  const addableColumns = columns.filter(column => !column.required && !existing.has(column.name))

  return {
    addableColumns,
    differences: [
      ...columns.flatMap(column =>
        addableColumns.includes(column)
          ? []
          : describeColumnDifference(column, existing.get(column.name)),
      ),
      ...[...existing.keys()].flatMap(name =>
        defined.has(name) ? [] : [`column ${name} is in the table but not in the definition`],
      ),
    ],
    partitioned: Boolean(
      spec?.fields.some(
        field => field['source-id'] === partitionSourceId && field.transform === 'identity',
      ),
    ),
  }
}

/**
 * The commit that appends optional columns to a table's current schema. Existing fields keep their
 * ids, so existing rows stay readable and hold null in the new columns. The commit fails if the
 * table or its schema changed after `metadataJson` was read.
 */
export function buildAddColumnsCommit(
  columns: readonly AnalyticsColumn[],
  metadataJson: string,
): IcebergTableCommit {
  const metadata = JSON.parse(metadataJson) as IcebergMetadataFile
  const schema = currentSchema(metadata)
  const lastColumnId = metadata['last-column-id']
  return {
    requirements: [
      { type: 'assert-table-uuid', uuid: metadata['table-uuid'] },
      { type: 'assert-current-schema-id', 'current-schema-id': schema['schema-id'] },
      { type: 'assert-last-assigned-field-id', 'last-assigned-field-id': lastColumnId },
    ],
    updates: [
      {
        action: 'add-schema',
        schema: {
          ...schema,
          'schema-id': Math.max(...metadata.schemas.map(s => s['schema-id'])) + 1,
          fields: [
            ...schema.fields,
            ...columns.map(({ name, type, required }, index) => ({
              id: lastColumnId + index + 1,
              name,
              type,
              required,
            })),
          ],
        },
      },
      // -1 is the schema this commit added.
      { action: 'set-current-schema', 'schema-id': -1 },
    ],
  }
}

function currentSchema(metadata: IcebergMetadataFile): IcebergSchema {
  const schema = metadata.schemas.find(s => s['schema-id'] === metadata['current-schema-id'])
  if (!schema) throw new Error('Iceberg metadata has no current schema')
  return schema
}

function describeColumnDifference(
  column: AnalyticsColumn,
  existing: { type: unknown; required: boolean } | undefined,
): string[] {
  if (!existing) return [`column ${column.name} is missing from the table`]
  const differences: string[] = []
  if (existing.type !== column.type) {
    differences.push(
      `column ${column.name} is ${JSON.stringify(existing.type)} in the table and "${column.type}" in the definition`,
    )
  }
  if (existing.required !== column.required) {
    differences.push(
      `column ${column.name} is ${existing.required ? 'required' : 'optional'} in the table and ${column.required ? 'required' : 'optional'} in the definition`,
    )
  }
  return differences
}
