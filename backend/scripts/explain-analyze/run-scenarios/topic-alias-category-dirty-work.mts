import { beginTransaction, write, type TransactionQuery } from '@data-stores/psql'
import { getTopicAliasCategoryMappingDirtyRows } from '@services/rss-feeds/topic-alias-category-dirty-state'
import { registerScenarioContract } from '../plan-expectations.mts'
import { runAndCapture } from '../run-support.mts'

export async function runTopicAliasDirtyPageScenario(): Promise<void> {
  try {
    await using transaction = await beginTransaction()
    await captureTopicAliasDirtyPage(transaction)
  } finally {
    // Rollback restores the rows. ANALYZE refreshes the estimates left by the fixture.
    await write(`/* seedExplainPendingAliasPrefix restoreStats */
      ANALYZE topic_aliases, topic_alias_category_mapping_reconciliations`)
  }
}

async function captureTopicAliasDirtyPage(transaction: TransactionQuery): Promise<void> {
  const { rows: pendingAliases } = await transaction<{ id: string }>(
    `/* seedExplainPendingAliasPrefix ids */
     SELECT id FROM topic_aliases
     WHERE alias LIKE 'seed-alias-%' AND alias <> 'seed-alias-0'
       AND topic_id IS NOT NULL AND unlink_requested_at IS NULL
     ORDER BY id LIMIT 1000`,
  )
  if (pendingAliases.length !== 1000) throw new Error('Alias dirty plan needs 1000 pending aliases')
  const ids = pendingAliases.map(row => row.id)
  await transaction(
    `/* seedExplainPendingAliasPrefix mark */
       UPDATE topic_aliases SET unlink_topic_id = topic_id, topic_id = NULL,
         unlink_requested_at = CURRENT_TIMESTAMP
       WHERE id = ANY($1::uuid[])`,
    [ids],
  )
  await transaction(`/* seedExplainPendingAliasPrefix analyze */
      ANALYZE topic_alias_category_mapping_reconciliations`)
  registerScenarioContract('topic-alias-category-dirty-page', {
    expectations: [
      {
        kind: 'usesIndexes',
        indexes: ['idx_topic_alias_category_mapping_reconciliations__updated_at'],
      },
      {
        kind: 'maxProcessedRows',
        relation: 'topic_alias_category_mapping_reconciliations',
        max: 25,
      },
    ],
    seededRows: { topic_aliases: 2_800, topic_alias_category_mapping_reconciliations: 2500 },
  })
  await runAndCapture(
    'topic-alias-category-dirty-page',
    async () => {
      const result = await getTopicAliasCategoryMappingDirtyRows(25, undefined, {
        query: transaction,
      })
      if (result.length !== 25) throw new Error('Alias dirty page needs 25 ready rows')
      return result
    },
    undefined,
    undefined,
    { transaction },
  )
}
