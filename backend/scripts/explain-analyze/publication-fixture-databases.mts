import { fork } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { Pool } from '@data-stores/psql'
import { resolveDatabaseConnectionString } from '@data-stores/psql/connection-string-env'
import { isLocalPostgresUrl } from '../local-database-url.mts'
import { addIsolatedCaptures, type IsolatedCaptures } from './capture-results.mts'
import type { ExplainDomain } from './explain-shards.mts'
import { fixturesForDomains } from './isolated-fixtures.mts'
import { continueAfterFailure } from './scenario-failures.mts'

function quoteIdentifier(identifier: string): string {
  return `"${identifier.replaceAll('"', '""')}"`
}

// FILE_COPY needs a disconnected template. Share the copy across this run's children
// before the ordinary scenarios open connections to the seed.
export async function runIsolatedFixtures(domains: readonly ExplainDomain[]): Promise<void> {
  const names = fixturesForDomains(domains).map(fixture => fixture.name)
  if (names.length === 0) return
  await continueAfterFailure('isolated fixture database', () => captureWithAdminPool(names))
}

async function captureWithAdminPool(names: readonly string[]): Promise<void> {
  const source = new URL(resolveDatabaseConnectionString())
  if (!isLocalPostgresUrl(source)) {
    throw new Error('Isolated fixtures require a local PostgreSQL seed')
  }
  const sourceName = decodeURIComponent(source.pathname.slice(1))
  if (!sourceName) throw new Error('Isolated fixtures require a named PostgreSQL seed database')

  const adminUrl = new URL(source)
  adminUrl.pathname = sourceName === 'template1' ? '/postgres' : '/template1'
  const admin = new Pool({
    connectionString: adminUrl.href,
    connectionTimeoutMillis: 5_000,
    max: 1,
    statement_timeout: 90_000,
  })
  admin.on('error', error => console.error('Fixture admin pool error', error))
  try {
    await captureOnDatabaseCopy(admin, source, sourceName, names)
  } finally {
    await admin.end()
  }
}

async function captureOnDatabaseCopy(
  admin: Pool,
  source: URL,
  sourceName: string,
  names: readonly string[],
): Promise<void> {
  const database = `voucha_tmp_6909_${randomUUID().replaceAll('-', '')}`
  try {
    await admin.query(
      `/* createIsolatedFixtureDatabase */ CREATE DATABASE ${quoteIdentifier(database)} TEMPLATE ${quoteIdentifier(sourceName)} STRATEGY FILE_COPY`,
    )
    const url = new URL(source)
    url.pathname = `/${database}`
    for (const name of names) {
      await continueAfterFailure(name, async () => {
        addIsolatedCaptures(await captureFixture(name, url.href))
      })
    }
  } finally {
    await admin.query(
      `/* dropIsolatedFixtureDatabase */ DROP DATABASE IF EXISTS ${quoteIdentifier(database)} WITH (FORCE)`,
    )
  }
}

function captureFixture(fixture: string, databaseUrl: string): Promise<IsolatedCaptures> {
  return new Promise((resolve, reject) => {
    const child = fork(
      fileURLToPath(new URL('./publication-fixture-child.mts', import.meta.url)),
      [fixture],
      {
        env: { ...process.env, DATABASE_URL: databaseUrl, READ_DATABASE_URL: databaseUrl },
      },
    )
    let captures: IsolatedCaptures | undefined
    child.once('message', message => {
      captures = message as IsolatedCaptures
    })
    child.once('error', reject)
    child.once('exit', (code, signal) => {
      if (code === 0 && captures) resolve(captures)
      else reject(new Error(`EXPLAIN fixture ${fixture} exited with ${signal ?? code}`))
    })
  })
}
