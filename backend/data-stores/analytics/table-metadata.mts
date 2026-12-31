import type { AnalyticsColumn, AnalyticsTableDefinition } from './table-columns.mts'

const PARTITION_COLUMN = 'event_date'

export interface AnalyticsTableDrift {
  /** Column differences that need a person; empty when the columns match. */
  differences: string[]
  partitioned: boolean
}

interface IcebergMetadataFile {
  'current-schema-id': number
  schemas: Array<{
    'schema-id': number
    fields: Array<{ id: number; name: string; type: unknown; required: boolean }>
  }>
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
  const schema = metadata.schemas.find(s => s['schema-id'] === metadata['current-schema-id'])
  if (!schema) throw new Error('Iceberg metadata has no current schema')
  const spec = metadata['partition-specs'].find(s => s['spec-id'] === metadata['default-spec-id'])
  const existing = new Map(schema.fields.map(field => [field.name, field]))
  const partitionSourceId = existing.get(PARTITION_COLUMN)?.id

  const defined = new Set<string>(columns.map(column => column.name))

  return {
    differences: [
      ...columns.flatMap(column => describeColumnDifference(column, existing.get(column.name))),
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
