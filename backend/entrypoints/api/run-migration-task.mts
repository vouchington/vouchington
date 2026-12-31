import { createMissingAnalyticsTables } from '@data-stores/analytics/create-missing-tables'
import { runAllMigrations } from '@data-stores/psql/migrate'

type MigrationOptions = NonNullable<Parameters<typeof runAllMigrations>[0]>

/** The deploy migration task: PostgreSQL migrations, then the analytics tables, then exit. */
export async function runMigrationTask(
  options: Omit<MigrationOptions, 'afterApply'> = {},
): Promise<void> {
  await runAllMigrations({ ...options, afterApply: createAnalyticsTables })
}

async function createAnalyticsTables(): Promise<void> {
  const result = await createMissingAnalyticsTables()
  if (result.status === 'ok') console.info('Analytics tables:', result)
}
