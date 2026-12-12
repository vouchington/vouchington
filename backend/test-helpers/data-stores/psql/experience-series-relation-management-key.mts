import { randomUUID } from 'node:crypto'
import type { QueryResult, QueryResultRow } from 'pg'

export interface SeriesSqlClient {
  query<T extends QueryResultRow = QueryResultRow>(
    sql: string,
    values?: readonly unknown[],
  ): Promise<QueryResult<T>>
}

export interface SeriesConnectedClient extends SeriesSqlClient {
  connect(): Promise<void>
  end(): Promise<void>
}

const SERIES_TABLES = [
  'relation__user__follow__experience_series',
  'relation__user__subscribe__experience_series',
] as const

const FOLLOW_USER_ID = '01900000-0000-7000-8000-000000000001'
const FOLLOW_SERIES_ID = '01900000-0000-7000-8000-000000000002'

// The shared test database is already at the current creator, so CREATE TABLE IF NOT EXISTS
// would hide the missing column. This database is the pre-change shape.
export async function withExperienceSeriesRelationDatabase(
  openMaintenance: () => SeriesConnectedClient,
  openDatabase: (name: string) => SeriesConnectedClient,
  run: (client: SeriesSqlClient) => Promise<void>,
): Promise<void> {
  const name = `voucha_tmp_7966_${randomUUID().replaceAll('-', '')}`
  const admin = openMaintenance()
  await admin.connect()
  try {
    await admin.query(`CREATE DATABASE ${quoteIdent(name)} TEMPLATE template0`)
    const client = openDatabase(name)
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

export async function createPreChangeExperienceSeriesRelationTables(
  client: SeriesSqlClient,
): Promise<void> {
  for (const table of SERIES_TABLES) {
    await client.query(`CREATE TABLE ${quoteIdent(table)} (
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

export async function insertPreChangeExperienceSeriesFollow(
  client: SeriesSqlClient,
): Promise<void> {
  await client.query(
    `INSERT INTO users (id) VALUES ('${FOLLOW_USER_ID}');
     INSERT INTO experience_series (id) VALUES ('${FOLLOW_SERIES_ID}');
     INSERT INTO relation__user__follow__experience_series (subject_id, object_id)
     VALUES ('${FOLLOW_USER_ID}', '${FOLLOW_SERIES_ID}');`,
  )
}

export async function readFollowManagementKeys(client: SeriesSqlClient): Promise<string[]> {
  const stored = await client.query<{ management_key: string }>(
    `SELECT management_key::text AS management_key
     FROM relation__user__follow__experience_series`,
  )
  return stored.rows.map(row => row.management_key)
}

export async function readManagementKeyColumn(
  client: SeriesSqlClient,
  table: string,
  indexNames: readonly string[],
): Promise<{ attgenerated: string; comment: string | null; indexes: string[] }> {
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
    [table, indexNames],
  )
  return {
    attgenerated: column.rows[0]?.attgenerated ?? '',
    comment: column.rows[0]?.comment ?? null,
    indexes: indexes.rows.map(row => row.indexname).toSorted(),
  }
}

function quoteIdent(identifier: string): string {
  if (!/^[a-z0-9_]+$/.test(identifier)) throw new Error(`Unsafe identifier: ${identifier}`)
  return `"${identifier}"`
}
