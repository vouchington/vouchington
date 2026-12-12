import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import pg from 'pg'
import { splitSqlStatements } from '@vouchington/postgres'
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
    await withSeriesDatabase(async client => {
      await createPreChangeRelationTables(client)
      await client.query(
        `INSERT INTO users (id) VALUES ('01900000-0000-7000-8000-000000000001');
         INSERT INTO experience_series (id) VALUES ('01900000-0000-7000-8000-000000000002');
         INSERT INTO relation__user__follow__experience_series (subject_id, object_id)
         VALUES ('01900000-0000-7000-8000-000000000001', '01900000-0000-7000-8000-000000000002');`,
      )

      await replaySeriesSchema(client)

      const stored = await client.query<{ management_key: string }>(
        `SELECT management_key::text FROM relation__user__follow__experience_series`,
      )
      expect(stored.rows).toHaveLength(1)
      expect(stored.rows[0]?.management_key).toMatch(
        /^[0-9a-f]{8}-[0-9a-f]{4}-8[0-9a-f]{3}-[ab][0-9a-f]{3}-[0-9a-f]{12}$/,
      )
      expect(await readSeriesManagementKey(client)).toEqual(expectedSeriesManagementKey())

      await replaySeriesSchema(client)
      expect(await readSeriesManagementKey(client)).toEqual(expectedSeriesManagementKey())
    })
  })

  it('still creates management_key when the relation tables do not exist yet', async () => {
    await withSeriesDatabase(async client => {
      await replaySeriesSchema(client)
      expect(await readSeriesManagementKey(client)).toEqual(expectedSeriesManagementKey())
    })
  })
})

async function replaySeriesSchema(client: pg.Client): Promise<void> {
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

async function readSeriesManagementKey(client: pg.Client): Promise<
  {
    table: string
    attgenerated: string
    comment: string | null
    indexes: string[]
  }[]
> {
  const shape = []
  for (const table of SERIES_TABLES) {
    const column = await client.query<{ attgenerated: string; comment: string | null }>(
      `SELECT attribute.attgenerated,
              col_description(attribute.attrelid, attribute.attnum) AS comment
       FROM pg_attribute AS attribute
       WHERE attribute.attrelid = $1::regclass
         AND attribute.attname = 'management_key'
         AND NOT attribute.attisdropped`,
      [table],
    )
    const indexes = await client.query<{ indexname: string }>(
      `SELECT indexname FROM pg_indexes WHERE tablename = $1 AND indexname = ANY($2::text[])`,
      [
        table,
        [
          getElectionIndexName(table, 'management_key'),
          getElectionIndexName(table, 'management_page'),
        ],
      ],
    )
    shape.push({
      table,
      attgenerated: column.rows[0]?.attgenerated ?? '',
      comment: column.rows[0]?.comment ?? null,
      indexes: indexes.rows.map(row => row.indexname).toSorted(),
    })
  }
  return shape
}

async function createPreChangeRelationTables(client: pg.Client): Promise<void> {
  for (const table of SERIES_TABLES) {
    await client.query(`CREATE TABLE ${table} (
      subject_id UUID NOT NULL REFERENCES users (id) ON DELETE CASCADE,
      object_id UUID NOT NULL REFERENCES experience_series (id) ON DELETE CASCADE,
      created_by_id UUID REFERENCES users ON DELETE SET NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
      deleted_at TIMESTAMPTZ,
      deleted_by_id UUID REFERENCES users ON DELETE SET NULL,
      PRIMARY KEY (subject_id, object_id)
    )`)
  }
}

// The shared test database is already at the current creator, so CREATE TABLE IF NOT EXISTS
// would hide the missing column. This database is the pre-change shape.
async function withSeriesDatabase(run: (client: pg.Client) => Promise<void>): Promise<void> {
  const name = `voucha_tmp_7966_${randomUUID().replaceAll('-', '')}`
  const admin = maintenanceClient()
  await admin.connect()
  try {
    await admin.query(`CREATE DATABASE ${quoteIdent(name)} TEMPLATE template0`)
    const client = databaseClient(name)
    await client.connect()
    try {
      await client.query('CREATE EXTENSION IF NOT EXISTS pgcrypto')
      await client.query('CREATE TABLE users (id UUID PRIMARY KEY)')
      await client.query('CREATE TABLE experience_series (id UUID PRIMARY KEY)')
      await run(client)
    } finally {
      await client.end()
    }
  } finally {
    await admin.query(`DROP DATABASE IF EXISTS ${quoteIdent(name)}`)
    await admin.end()
  }
}

function maintenanceClient(): pg.Client {
  const databaseUrl = process.env.DATABASE_URL
  if (!databaseUrl) return new pg.Client({ database: 'postgres' })
  const url = new URL(databaseUrl)
  url.pathname = '/postgres'
  return new pg.Client({ connectionString: url.toString() })
}

function databaseClient(name: string): pg.Client {
  const databaseUrl = process.env.DATABASE_URL
  if (!databaseUrl) return new pg.Client({ database: name })
  const url = new URL(databaseUrl)
  url.pathname = `/${name}`
  return new pg.Client({ connectionString: url.toString() })
}

function quoteIdent(identifier: string): string {
  if (!/^[a-z0-9_]+$/.test(identifier)) throw new Error(`Unsafe identifier: ${identifier}`)
  return `"${identifier}"`
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}
