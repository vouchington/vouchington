import { describe, expect, it } from 'vitest'
import type { AnalyticsTableDefinition } from './table-columns.mts'
import {
  buildAddColumnsCommit,
  buildIcebergTableMetadata,
  findAnalyticsTableDrift,
} from './table-metadata.mts'

const definition: AnalyticsTableDefinition = {
  columns: [
    { name: 'event_date', type: 'date', required: true },
    { name: 'hits', type: 'long', required: true },
  ],
}

const eventDate = { id: 4, name: 'event_date', type: 'date', required: true }
const hits = { id: 7, name: 'hits', type: 'long', required: true }

/** A format-v2 metadata file with an older schema and spec beside the current ones. */
function metadataFile(
  fields: Array<{ id: number; name: string; type: string; required: boolean }>,
  partitionFields = [{ 'source-id': 4, transform: 'identity' }],
) {
  return JSON.stringify({
    'table-uuid': 'table-1',
    'last-column-id': 9,
    'current-schema-id': 1,
    schemas: [
      { 'schema-id': 0, fields: [] },
      { 'schema-id': 1, fields },
    ],
    'default-spec-id': 1,
    'partition-specs': [
      { 'spec-id': 0, fields: [] },
      { 'spec-id': 1, fields: partitionFields },
    ],
  })
}

describe('buildIcebergTableMetadata', () => {
  it('numbers the columns and partitions on event_date by identity', () => {
    expect(buildIcebergTableMetadata(definition)).toEqual({
      iceberg: {
        schema: {
          fields: [
            { id: 1, name: 'event_date', type: 'date', required: true },
            { id: 2, name: 'hits', type: 'long', required: true },
          ],
        },
        partitionSpec: {
          fields: [{ sourceId: 1, transform: 'identity', name: 'event_date_part' }],
        },
      },
    })
  })

  it('rejects a definition without event_date', () => {
    expect(() => buildIcebergTableMetadata({ columns: [] })).toThrow('event_date')
  })
})

describe('findAnalyticsTableDrift', () => {
  it('accepts matching columns partitioned on event_date', () => {
    expect(findAnalyticsTableDrift(definition, metadataFile([eventDate, hits]))).toEqual({
      differences: [],
      addableColumns: [],
      partitioned: true,
    })
  })

  it('reports an unpartitioned table without a column difference', () => {
    expect(findAnalyticsTableDrift(definition, metadataFile([eventDate, hits], []))).toEqual({
      differences: [],
      addableColumns: [],
      partitioned: false,
    })
  })

  it('names missing, unexpected, retyped and differently required columns', () => {
    const drift = findAnalyticsTableDrift(
      definition,
      metadataFile([
        { ...eventDate, type: 'string', required: false },
        { id: 9, name: 'extra', type: 'long', required: false },
      ]),
    )
    expect(drift.differences).toEqual([
      'column event_date is "string" in the table and "date" in the definition',
      'column event_date is optional in the table and required in the definition',
      'column hits is missing from the table',
      'column extra is in the table but not in the definition',
    ])
  })
  it('separates a missing optional column from differences that need a person', () => {
    const note = { name: 'note', type: 'string', required: false } as const
    const drift = findAnalyticsTableDrift(
      { columns: [...definition.columns, note] },
      metadataFile([eventDate]),
    )
    expect(drift).toMatchObject({
      differences: ['column hits is missing from the table'],
      addableColumns: [note],
    })
  })
})

describe('buildAddColumnsCommit', () => {
  it('appends after the highest id ever used and pins the schema it read', () => {
    const commit = buildAddColumnsCommit(
      [
        { name: 'client', type: 'string', required: false },
        { name: 'platform', type: 'string', required: false },
      ],
      metadataFile([eventDate, hits]),
    )
    expect(commit).toEqual({
      requirements: [
        { type: 'assert-table-uuid', uuid: 'table-1' },
        { type: 'assert-current-schema-id', 'current-schema-id': 1 },
        { type: 'assert-last-assigned-field-id', 'last-assigned-field-id': 9 },
      ],
      updates: [
        {
          action: 'add-schema',
          schema: {
            'schema-id': 2,
            fields: [
              eventDate,
              hits,
              { id: 10, name: 'client', type: 'string', required: false },
              { id: 11, name: 'platform', type: 'string', required: false },
            ],
          },
        },
        { action: 'set-current-schema', 'schema-id': -1 },
      ],
    })
  })
})
