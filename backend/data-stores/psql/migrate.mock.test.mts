import { describe, expect, it, vi } from 'vitest'
import { createMigrationInitializationFixture } from '@voucha/test-helpers/migration-initialization'
import { loadSqlParserModule } from '@vouchington/postgres'
import { runViews } from './migrate.mts'

import { migrationParser } from '@voucha/test-helpers/migration-initialization-mocks'

vi.mock<typeof import('@vouchington/postgres')>(import('@vouchington/postgres'), async original => {
  const { mockMigrationPostgres } =
    await import('@voucha/test-helpers/migration-initialization-mocks')
  return mockMigrationPostgres(original)
})

describe('migration SQL initialization', () => {
  it('propagates parser failures before executing view SQL', async () => {
    expect(loadSqlParserModule).toBe(migrationParser)
    const fixture = await createMigrationInitializationFixture()
    const reason = new Error('SQL parser initialization failed')
    migrationParser.mockRejectedValueOnce(reason)
    await expect(runViews(fixture.options)).rejects.toBe(reason)
    expect(fixture.sqlAttempts).toBe(0)
  })
})
