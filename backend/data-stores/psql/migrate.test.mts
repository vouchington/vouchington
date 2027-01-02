import { randomUUID } from 'node:crypto'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import pg from 'pg'
import { describe, expect, it, vi } from 'vitest'
import { logger as sharedLogger } from '@ts-shared/utils/logger'
import { stringFromUnknown } from '@ts-shared/utils/string-from-unknown'

import { createMigrationPlatformFixture } from '@voucha/test-helpers/migration-platform'

import {
  CRAWL_TIERS_VIEW_CREATE_MARKER,
  SYNC_RSS_FEED_FETCH_STATE_TIERS_SQL,
} from './migration-runner/sync-rss-feed-fetch-state-tiers.mts'
import type { QueryExecutor, QueryInput } from './types.mts'
import { getFilesFromFolder } from '@vouchington/postgres'
import {
  applyAllMigrations,
  FIXED_MIGRATION_MODULES,
  runAllMigrations,
  runConfigDriven,
  runMigrations,
  runViews,
} from './migrate.mts'
import { migrationLogger } from './migration-runner/migration-logger.mts'

describe('FIXED_MIGRATION_MODULES', () => {
  it('holds every fixed .mts migration, so compiled executables never import one by path', () => {
    const files = getFilesFromFolder(join(import.meta.dirname, 'migrations'), ['.mts'])
    expect(Object.keys(FIXED_MIGRATION_MODULES).toSorted()).toEqual(files)
  })

  it('is what runMigrations hands the fixed migration runner', async () => {
    const run = vi.fn<(folder: string, options?: object) => Promise<void>>().mockResolvedValue()
    await runMigrations({ runMigrations: run })
    expect(run).toHaveBeenCalledExactlyOnceWith(join(import.meta.dirname, 'migrations'), {
      logger: migrationLogger,
      migrationModules: FIXED_MIGRATION_MODULES,
    })
  })
})

describe('applyAllMigrations', () => {
  it('passes the forced CLI flag through the all-migrations entry point', async () => {
    process.argv.push('--forced')
    const apply = vi.fn<typeof applyAllMigrations>().mockResolvedValue(undefined)
    const exit = vi.fn<typeof process.exit>()
    const logger = { error: vi.fn<(error: unknown) => void>(), log: vi.fn<() => void>() }

    try {
      await runAllMigrations({ apply, exit, logger })
      expect(apply).toHaveBeenCalledWith(expect.any(String), {
        forced: true,
      })
      expect(exit).toHaveBeenNthCalledWith(1, 0)
      expect(logger.error).not.toHaveBeenCalled()
    } finally {
      process.argv.splice(process.argv.lastIndexOf('--forced'), 1)
    }
  })

  it('reports application failures without leaking the error message', async () => {
    const failure = new Error('migration DDL failed')
    const apply = vi.fn<typeof applyAllMigrations>().mockRejectedValue(failure)
    const exit = vi.fn<typeof process.exit>()
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
    vi.stubEnv('NODE_ENV', 'production')
    vi.stubEnv('CI', '')

    try {
      await runAllMigrations({ apply, exit })

      expect(consoleError).toHaveBeenCalledTimes(1)
      const loggedValues = consoleError.mock.calls.flat()
      expect(loggedValues.every(value => typeof value === 'string')).toBe(true)
      expect(loggedValues.join(' ')).not.toContain(failure.message)
      expect(loggedValues.join(' ')).not.toContain('\n')
      expect(exit).toHaveBeenCalledExactlyOnceWith(1)
    } finally {
      consoleError.mockRestore()
      vi.unstubAllEnvs()
    }
  })

  it('logs each config-driven migration through the shared logger by default', async () => {
    const info = vi.spyOn(sharedLogger, 'info').mockImplementation(() => {})
    try {
      await runConfigDriven({ writer: makeMigrationWriter([]) })

      expect(info.mock.calls.length).toBeGreaterThan(0)
      for (const [message, fields] of info.mock.calls) {
        expect(message).toBe('Database migration output')
        expect(fields).toEqual({
          detail: expect.stringMatching(/^Config-driven migration .+ complete!$/),
        })
      }
    } finally {
      info.mockRestore()
    }
  })

  it('keeps ordinary view rebuilds on the non-forced path', async () => {
    const root = await mkdtemp(join(tmpdir(), 'voucha-views-'))
    const folder = join(root, 'views')
    const viewName = `view_${randomUUID().replaceAll('-', '')}`
    const statements: string[] = []

    try {
      await mkdir(folder)
      await writeFile(
        join(folder, 'view.sql'),
        `CREATE OR REPLACE VIEW ${viewName} AS SELECT 1 AS id;`,
      )

      await runViews({ folder, writer: makeMigrationWriter(statements) })

      expect(statements).toEqual([
        `/* runViews */ CREATE OR REPLACE VIEW ${viewName} AS SELECT 1 AS id`,
      ])
    } finally {
      await rm(root, { force: true, recursive: true })
    }
  })

  it('syncs crawl_tier inside the supplied view transaction for the default views folder', async () => {
    const transactions: string[][] = []
    const outerStatements: string[] = []
    const logger = { error: vi.fn<() => void>(), log: vi.fn<() => void>() }

    await runViews({
      logger,
      writer: makeMigrationWriter(outerStatements),
      withTransaction: async handler => {
        const statements: string[] = []
        transactions.push(statements)
        return handler(makeMigrationWriter(statements))
      },
    })

    expect(outerStatements).toEqual([])
    const crawlTierTx = transactions.filter(statements =>
      statements.some(sql => sql.includes(CRAWL_TIERS_VIEW_CREATE_MARKER)),
    )
    expect(crawlTierTx).toHaveLength(1)
    expect(crawlTierTx[0]!.at(-1)).toBe(SYNC_RSS_FEED_FETCH_STATE_TIERS_SQL)
    const otherTxSyncs = transactions.filter(
      statements =>
        !statements.some(sql => sql.includes(CRAWL_TIERS_VIEW_CREATE_MARKER)) &&
        statements.includes(SYNC_RSS_FEED_FETCH_STATE_TIERS_SQL),
    )
    expect(otherTxSyncs).toEqual([])
  })

  it('awaits fixed migrations and forwards one owned client through generated and view phases', async () => {
    const client = Object.assign(new pg.Client(), { release: () => {} })
    const fixture = await createMigrationPlatformFixture(client)
    const logger = { error: vi.fn<() => void>(), log: vi.fn<() => void>() }
    const operation = applyAllMigrations(fixture.root, { logger, platform: fixture.platform })
    // Observe rejection immediately, while the fixed phase is deliberately gated.
    const settled = operation
      .then(() => ({ status: 'fulfilled' as const }))
      .catch((err: unknown) => ({ status: 'rejected' as const, reason: err }))
    let primary: unknown
    let failed = false
    try {
      await Promise.race([fixture.fixedStarted, operation])
      expect(fixture.calls).toEqual([
        {
          phase: 'fixed',
          client: fixture.client,
          input: join(fixture.root, 'migrations'),
          logger,
        },
      ])
      fixture.releaseFixed()
      await operation
      expect(fixture.sessions).toBe(1)
      expect(fixture.calls.every(call => call.client === fixture.client)).toBe(true)
      const sql = fixture.calls.filter(call => call.phase === 'write').map(call => call.input)
      expect(sql).toContain('/* runConfigDrivenStatements */ SELECT 41 AS generated')
      expect(sql).toContain('/* runViews */ SELECT 42 AS view_phase')
      expect(sql.indexOf('/* runConfigDrivenStatements */ SELECT 41 AS generated')).toBeLessThan(
        sql.indexOf('/* runViews */ SELECT 42 AS view_phase'),
      )
    } catch (err) {
      primary = err
      failed = true
    }
    fixture.releaseFixed()
    const outcome = await settled
    const errors: unknown[] = failed ? [primary] : []
    if (outcome.status === 'rejected' && (!failed || !Object.is(outcome.reason, primary)))
      errors.push(outcome.reason)
    try {
      await fixture.close()
    } catch (err) {
      errors.push(err)
    }
    if (errors.length === 1) throw errors[0]
    if (errors.length > 1)
      throw new AggregateError(errors, 'Migration forwarding and cleanup failed', {
        cause: errors[0],
      })
  })
})

function makeMigrationWriter(statements: string[]): QueryExecutor {
  return (input: QueryInput): Promise<pg.QueryResult> => {
    statements.push(stringFromUnknown(input))
    return Promise.resolve({ command: '', fields: [], oid: 0, rowCount: 0, rows: [] })
  }
}
