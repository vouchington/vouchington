import { fork } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { Pool } from '@data-stores/psql'
import { resolveDatabaseConnectionString } from '@data-stores/psql/connection-string-env'
import { isLocalPostgresUrl } from '../local-database-url.mts'
import { addIsolatedCaptures, type IsolatedCaptures } from './capture-results.mts'
import type { PublicationFixture } from './publication-fixture-child.mts'
import { continueAfterFailure } from './scenario-failures.mts'

function quoteIdentifier(identifier: string): string {
  return `"${identifier.replaceAll('"', '""')}"`
}

export async function withPublicationFixtureDatabases(
  run: (runFixtures: () => Promise<void>) => Promise<void>,
): Promise<void> {
  const source = new URL(resolveDatabaseConnectionString())
  if (!isLocalPostgresUrl(source)) {
    throw new Error('Publication fixtures require a local PostgreSQL seed')
  }
  const sourceName = decodeURIComponent(source.pathname.slice(1))
  if (!sourceName) throw new Error('Publication fixtures require a named PostgreSQL seed database')

  const adminUrl = new URL(source)
  adminUrl.pathname = sourceName === 'template1' ? '/postgres' : '/template1'
  const admin = new Pool({
    connectionString: adminUrl.href,
    connectionTimeoutMillis: 5_000,
    max: 1,
    statement_timeout: 90_000,
  })
  await using ownedDatabases = {
    databases: new Map<PublicationFixture, string>(),
    async [Symbol.asyncDispose]() {
      try {
        // These commands share one connection. The pool serializes its checkouts.
        const drops = await Promise.allSettled(
          [...this.databases.values()].map(database =>
            admin.query(`DROP DATABASE IF EXISTS ${quoteIdentifier(database)} WITH (FORCE)`),
          ),
        )
        const failures = drops.flatMap((result): unknown[] =>
          result.status === 'rejected' ? [result.reason] : [],
        )
        if (failures.length)
          throw new AggregateError(failures, 'Could not drop publication fixture databases')
      } finally {
        await admin.end()
      }
    },
  }
  // Take both physical copies before the shard opens a connection to the seed. Each family
  // commits changes and can vacuum its own copy without changing the other family's plans.
  for (const fixture of ['notification-visibility', 'publication-scope'] as const) {
    const database = `voucha_tmp_6909_${randomUUID().replaceAll('-', '')}`
    ownedDatabases.databases.set(fixture, database)
    await admin.query(
      `CREATE DATABASE ${quoteIdentifier(database)} TEMPLATE ${quoteIdentifier(sourceName)} STRATEGY FILE_COPY`,
    )
  }
  await run(async () => {
    for (const [fixture, database] of ownedDatabases.databases) {
      await continueAfterFailure(fixture, async () => {
        const url = new URL(source)
        url.pathname = `/${database}`
        addIsolatedCaptures(await captureFixture(fixture, url.href))
      })
    }
  })
}

function captureFixture(
  fixture: PublicationFixture,
  databaseUrl: string,
): Promise<IsolatedCaptures> {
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
