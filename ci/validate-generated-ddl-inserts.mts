import { fileURLToPath } from 'node:url'
import { postgresIdempotentInsert, type PostgresCompleteCatalog } from 'no-mistakes'

import generateStagingRssFeedsSQL from '../backend/data-stores/psql/config-driven/0080-00-01a-staging-rss-feeds.mts'
import { loadGeneratedConfigDrivenSql } from './generated-ddl-inserts/load-generated-config-driven-sql.mts'

const configDrivenDir = fileURLToPath(
  new URL('../backend/data-stores/psql/config-driven/', import.meta.url),
)

export async function checkGeneratedDdlInserts(
  catalog: PostgresCompleteCatalog,
): Promise<string[]> {
  const generated = await loadGeneratedConfigDrivenSql(configDrivenDir)
  // CI normally gets empty SQL from this staging-only generator.
  const inputs = generated.map(({ file, sql }) => ({
    fileName: file,
    sql: file === '0080-00-01a-staging-rss-feeds.mts' ? generateStagingRssFeedsSQL('staging') : sql,
  }))
  return checkReplay(catalog, inputs)
}

export async function checkReplay(
  catalog: PostgresCompleteCatalog,
  inputs: { fileName: string; sql: string }[],
): Promise<string[]> {
  const report = await postgresIdempotentInsert({
    catalog,
    inputs,
    replaySafeTriggerFunctions: [
      'fn_update_updated_at',
      'fn_lock_agent_moderation_transparency_agent',
      'fn_project_topic_aliases',
      'fn_ensure_active_topic_references',
      'fn_ensure_topic_merge_slug_alias_not_reserved',
      // Unchanged topic and unlink state return before dirtying the mapping.
      'fn_project_mark_topic_alias_category_mapping_dirty',
      // Reads the account kind and either rejects the role or returns NEW unchanged.
      'fn_reject_role_user_is_not_system',
    ],
    triggerWrittenColumns: {
      fn_update_updated_at: ['updated_at'],
      fn_reject_role_user_is_not_system: [],
    },
  })
  return [
    ...report.findings.map(({ message }) => message),
    ...report.diagnostics.map(({ message }) => message),
    ...report.advisories.map(({ message }) => message),
  ]
}
