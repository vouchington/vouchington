import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { onTestFinished } from 'vitest'
import type { runViews } from '@data-stores/psql/migrate'

/**
 * The folder holds one view, so running views before the parser loads reaches the writer and the
 * test sees an SQL attempt.
 */
export async function createMigrationInitializationFixture() {
  const acquired = Promise.withResolvers<string | undefined>()
  onTestFinished(async () => {
    const directory = await acquired.promise
    if (directory) await rm(directory, { recursive: true, force: true })
  })
  try {
    const directory = await mkdtemp(join(tmpdir(), 'voucha-migration-initialization-'))
    acquired.resolve(directory)
    await writeFile(
      join(directory, 'initialization_probe.sql'),
      'CREATE OR REPLACE VIEW initialization_probe AS SELECT 1;\n',
    )
    let sqlAttempts = 0
    const options: NonNullable<Parameters<typeof runViews>[0]> = {
      forced: true,
      folder: directory,
      writer: async () => {
        sqlAttempts += 1
        throw new Error('Initializer failure control must not execute SQL')
      },
    }
    return {
      options,
      get sqlAttempts() {
        return sqlAttempts
      },
    }
  } catch (err) {
    acquired.resolve(undefined)
    throw err
  }
}
