import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import pg from 'pg'
import { splitSqlStatements } from '@vouchington/postgres'
import {
  createPreChangeExperienceSeriesRelationTables,
  insertPreChangeExperienceSeriesFollow,
  readFollowManagementKeys,
  readManagementKeyColumn,
  withExperienceSeriesRelationDatabase,
  type SeriesConnectedClient,
} from '@voucha/test-helpers/data-stores/psql/experience-series-relation-management-key'
import generateEntityRelationsSql from '../config-driven/0000-00-01-entity-relations.mts'
import generateEntityRelationIndexesSql from '../config-driven/0000-00-01b-entity-relation-indexes.mts'
import { getElectionIndexName } from '../config-driven/utils/election-sql-identifiers.mts'

const SERIES_TABLES = [
  'relation__user__follow__experience_series',
  'relation__user__subscribe__experience_series',
] as const

const MANAGEMENT_KEY_EXPRESSION = `management_key UUID GENERATED ALWAYS AS (
      pg_catalog.overlay(pg_catalog.overlay(left(encode(sha256(uuid_send(subject_id) || uuid_send(object_id)),
        'hex'), 32), '8', 13, 1), 'a', 17, 1)::uuid
    ) STORED`

const migrationSql = readFileSync(
  new URL(
    '../migrations/0766-00-00-experience-series-relation-management-key.sql',
    import.meta.url,
  ),
  'utf8',
)

describe('experience series relation management_key on an existing database', () => {
  it('keeps the repair expression identical to the table creator', () => {
    expect(
      generateEntityRelationsSql().match(new RegExp(escapeRegExp(MANAGEMENT_KEY_EXPRESSION), 'g')),
    ).toHaveLength(SERIES_TABLES.length)
    expect(
      migrationSql.match(new RegExp(escapeRegExp(MANAGEMENT_KEY_EXPRESSION), 'g')),
    ).toHaveLength(SERIES_TABLES.length)
  })

  it('adds management_key before the config-driven comments and indexes replay', async () => {
    await withExperienceSeriesRelationDatabase(maintenanceClient, openClient, async client => {
      await createPreChangeExperienceSeriesRelationTables(client)
      await insertPreChangeExperienceSeriesFollow(client)

      await replaySeriesSchema(client)

      const stored = await readFollowManagementKeys(client)
      expect(stored).toHaveLength(1)
      expect(stored[0]).toMatch(
        /^[0-9a-f]{8}-[0-9a-f]{4}-8[0-9a-f]{3}-[ab][0-9a-f]{3}-[0-9a-f]{12}$/,
      )
      expect(await readSeriesManagementKey(client)).toEqual(expectedSeriesManagementKey())

      await replaySeriesSchema(client)
      expect(await readSeriesManagementKey(client)).toEqual(expectedSeriesManagementKey())
    })
  })

  it('still creates management_key when the relation tables do not exist yet', async () => {
    await withExperienceSeriesRelationDatabase(maintenanceClient, openClient, async client => {
      await replaySeriesSchema(client)
      expect(await readSeriesManagementKey(client)).toEqual(expectedSeriesManagementKey())
    })
  })
})

async function replaySeriesSchema(client: SeriesConnectedClient): Promise<void> {
  await client.query(migrationSql)
  for (const statement of seriesStatements(generateEntityRelationsSql())) {
    await client.query(statement)
  }
  for (const statement of seriesStatements(generateEntityRelationIndexesSql())) {
    await client.query(statement)
  }
}

function seriesStatements(sql: string): string[] {
  return splitSqlStatements(sql).filter(statement =>
    SERIES_TABLES.some(table => statement.includes(table)),
  )
}

function expectedSeriesManagementKey(): {
  table: string
  attgenerated: string
  comment: string
  indexes: string[]
}[] {
  return SERIES_TABLES.map(table => ({
    table,
    attgenerated: 's',
    comment:
      'Viewer-specific opaque series identifier for paging and removing active relationships.',
    indexes: [
      getElectionIndexName(table, 'management_key'),
      getElectionIndexName(table, 'management_page'),
    ].toSorted(),
  }))
}

async function readSeriesManagementKey(client: SeriesConnectedClient): Promise<
  {
    table: string
    attgenerated: string
    comment: string | null
    indexes: string[]
  }[]
> {
  const shape = []
  for (const table of SERIES_TABLES) {
    const column = await readManagementKeyColumn(client, table, [
      getElectionIndexName(table, 'management_key'),
      getElectionIndexName(table, 'management_page'),
    ])
    shape.push({ table, ...column })
  }
  return shape
}

function maintenanceClient(): SeriesConnectedClient {
  return openClient('postgres')
}

function openClient(database: string): SeriesConnectedClient {
  const databaseUrl = process.env.DATABASE_URL
  if (!databaseUrl) return new pg.Client({ database })
  const url = new URL(databaseUrl)
  url.pathname = `/${database}`
  return new pg.Client({ connectionString: url.toString() })
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}
