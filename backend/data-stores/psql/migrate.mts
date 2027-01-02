import path from 'node:path'
import { loadSqlParserModule, type MigrationModules, type Psql } from '@vouchington/postgres'
import {
  runViews as runPlatformViews,
  type RunViewsOptions as PlatformRunViewsOptions,
} from '@vouchington/postgres/views'
import onError, { flushSentry } from '@modules/on-error'
import {
  cleanupPartitions,
  createMonthlyPartitions,
} from './migration-runner/monthly-partitions.mts'
import {
  createClassifierResultRange,
  retireClassifierResultRange,
} from './migration-runner/operator-classifier-partitions.mts'
import { createUserDataRequestRange } from './migration-runner/operator-user-data-request-partitions.mts'
import { retireUserDataRequestRange } from './migration-runner/operator-user-data-request-retirement.mts'
import {
  runConfigDriven as runConfigDrivenFromFolder,
  type RunConfigDrivenOptions,
} from './migration-runner/migrations.mts'
import { migrationLogger } from './migration-runner/migration-logger.mts'
import { refreshMaterializedView } from './migration-runner/refresh-materialized-view.mts'
import { createCrawlTiersSyncTransactionRunner } from './migration-runner/sync-rss-feed-fetch-state-tiers.mts'
import { psql, withTransactionOptions, write } from './setup.mts'
import type { PoolClient } from './types.mts'
import { buildGeneratedViewSources } from './views/generated-view-sources.mts'
import * as finiteValuesMigration from './migrations/0000-00-00-0-finite-values.mts'

export { runSplitStep, type SplitStep } from './migration-runner/first-split.mts'
export { assertNoPendingClassifierWork } from './migration-runner/classifier-partition-pending-work.mts'

const __dirname = import.meta.dirname

// The fixed `.mts` migrations, imported here so they are part of the program instead of being
// imported by path: the AOT executables only run code compiled into them. A test keeps this
// map equal to the folder's `.mts` files.
export const FIXED_MIGRATION_MODULES: MigrationModules = {
  '0000-00-00-0-finite-values.mts': finiteValuesMigration,
}
const DEFAULT_VIEWS_FOLDER = path.resolve(__dirname, 'views')

type RunViewsOptions = Partial<Omit<PlatformRunViewsOptions, 'folder' | 'generated' | 'writer'>> & {
  folder?: string
  writer?: PlatformRunViewsOptions['writer']
}

export {
  cleanupPartitions,
  createClassifierResultRange,
  createUserDataRequestRange,
  createMonthlyPartitions,
  refreshMaterializedView,
  retireClassifierResultRange,
  retireUserDataRequestRange,
  type RunConfigDrivenOptions,
}

type MigrationPlatform = Pick<Psql, 'runMigrations' | 'withMigrationSession' | 'write'>

export async function runMigrations(platform: Pick<Psql, 'runMigrations'> = psql) {
  await platform.runMigrations(path.resolve(__dirname, 'migrations'), {
    logger: migrationLogger,
    migrationModules: FIXED_MIGRATION_MODULES,
  })
}

function generatedViewsForFolder(folder: string) {
  return folder === DEFAULT_VIEWS_FOLDER ? buildGeneratedViewSources() : []
}

export async function runViews(options: RunViewsOptions = {}) {
  if (options.forced) await loadSqlParserModule()
  const folder = path.resolve(options.folder ?? DEFAULT_VIEWS_FOLDER)
  const writer = options.writer ?? write
  const logger = options.logger ?? migrationLogger
  const withTransaction =
    folder === DEFAULT_VIEWS_FOLDER
      ? createCrawlTiersSyncTransactionRunner(
          options.withTransaction ?? (handler => withTransactionOptions({}, handler)),
        )
      : options.withTransaction
  await runPlatformViews({
    ...options,
    folder,
    generated: generatedViewsForFolder(folder),
    writer,
    logger,
    withTransaction,
  })
}

export async function runConfigDriven(options: RunConfigDrivenOptions = {}) {
  await runConfigDrivenFromFolder(__dirname, { logger: migrationLogger, ...options })
}

export async function applyAllMigrations(
  rootDir = __dirname,
  options: {
    forced?: boolean
    logger?: Pick<Console, 'error' | 'log'>
    platform?: MigrationPlatform
  } = {},
): Promise<void> {
  const logger = options.logger ?? migrationLogger
  const platform = options.platform ?? psql
  const forced = options.forced
  await applyMigrationsInSession(rootDir, forced, logger, platform)
}

async function applyViewsAndSyncTiers(
  rootDir: string,
  forced: boolean | undefined,
  logger: Pick<Console, 'error' | 'log'>,
  writer: NonNullable<RunConfigDrivenOptions['writer']>,
  client: PoolClient,
): Promise<void> {
  const folder = path.resolve(rootDir, 'views')
  const withTransaction =
    folder === DEFAULT_VIEWS_FOLDER
      ? createCrawlTiersSyncTransactionRunner(handler =>
          withTransactionOptions({ client }, handler),
        )
      : undefined
  await runPlatformViews({
    folder,
    generated: generatedViewsForFolder(folder),
    forced,
    logger,
    writer,
    withTransaction,
  })
}

async function applyMigrationsInSession(
  rootDir: string,
  forced: boolean | undefined,
  logger: Pick<Console, 'error' | 'log'>,
  platform: MigrationPlatform,
): Promise<void> {
  await loadSqlParserModule()
  await platform.withMigrationSession(async client => {
    const writer: NonNullable<RunConfigDrivenOptions['writer']> = (input, values) =>
      platform.write(input, values, { client })
    await platform.runMigrations(path.resolve(rootDir, 'migrations'), {
      client,
      logger,
      ...(rootDir === __dirname && { migrationModules: FIXED_MIGRATION_MODULES }),
    })
    await runConfigDrivenFromFolder(rootDir, { logger, writer })
    return applyViewsAndSyncTiers(rootDir, forced, logger, writer, client)
  })
}

export async function runAllMigrations(
  options: {
    /** Runs once every migration has applied, before the process exits. Its failure exits 1. */
    afterApply?: () => Promise<void>
    apply?: typeof applyAllMigrations
    exit?: typeof process.exit
    logger?: Pick<Console, 'error' | 'log'>
  } = {},
): Promise<void> {
  const apply = options.apply ?? applyAllMigrations
  const exit = options.exit ?? process.exit
  const logger = options.logger ?? migrationLogger
  let applied = false
  try {
    const applyOptions: Parameters<typeof apply>[1] = {
      forced: process.argv.includes('--forced'),
    }
    await apply(__dirname, applyOptions)
    applied = true
    logger.log('Migrations complete!')
    await options.afterApply?.()
  } catch (err) {
    const failure = new Error(
      applied
        ? 'PostgreSQL migrations completed, but the step that runs after them failed.'
        : 'Migration application did not complete; previously applied schema changes may have committed.',
      { cause: err },
    )
    onError(failure)
    await flushSentry()
    return exit(1)
  }
  exit(0)
}

if (import.meta.main) {
  /* c8 ignore next -- direct-execution entry; exercised by the docker migrate smoke. */
  await runAllMigrations()
}
