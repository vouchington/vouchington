import path from 'node:path'
import {
  readMigrationFile,
  runConfigDriven as runPlatformConfigDriven,
  type RunConfigDrivenOptions as PlatformRunConfigDrivenOptions,
} from '@vouchington/postgres'
import onError from '@modules/on-error'
import { seedStagingAdminTotp } from './staging-admin.mts'
import { beginTransaction, write } from '../setup.mts'
import type { QueryExecutor } from '../types.mts'
import { readCanonicalConfigDrivenGenerator } from './config-driven-generators.mts'

export interface RunConfigDrivenOptions {
  folder?: string
  logger?: PlatformRunConfigDrivenOptions['logger']
  writer?: QueryExecutor
}

export async function runConfigDriven(rootDir: string, options: RunConfigDrivenOptions = {}) {
  const folder = options.folder ?? path.resolve(rootDir, 'config-driven')
  const isCanonicalFolder =
    path.resolve(folder) === path.resolve(import.meta.dirname, '../config-driven')
  await runPlatformConfigDriven(folder, {
    target: options.writer ? { writer: options.writer } : { beginTransaction },
    reportError: onError,
    readFile: (readFolder, file) =>
      isCanonicalFolder && file.endsWith('.mts')
        ? readCanonicalConfigDrivenGenerator(file)
        : readMigrationFile(readFolder, file),
    ...(options.logger && { logger: options.logger }),
  })
  // The admin ID used as encryption context exists only after the SQL seeds run.
  if (isCanonicalFolder) await seedStagingAdminTotp(options.writer ?? write)
}
