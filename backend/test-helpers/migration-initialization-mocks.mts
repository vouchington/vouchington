import { vi } from 'vitest'

export const migrationParser = vi.fn<typeof import('@vouchington/postgres').loadSqlParserModule>()

/** Preload and test registration must return the same function, never a second mock identity. */
export async function mockMigrationPostgres(
  original: () => Promise<typeof import('@vouchington/postgres')>,
): Promise<typeof import('@vouchington/postgres')> {
  const actual = await original()
  migrationParser.mockImplementation(actual.loadSqlParserModule)
  return { ...actual, loadSqlParserModule: migrationParser }
}
