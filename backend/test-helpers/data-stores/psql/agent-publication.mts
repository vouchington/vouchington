import { loadSqlParserModule, splitSqlStatements } from '@vouchington/postgres'
import { createPrivateRaceSchema } from '../../private-race-schema.mts'
import { withCommittedPostgresTransactionForTest } from '../../postgres-transaction.mts'
import type { QueryExecutor, TransactionQuery } from '@data-stores/psql'
import generateSeed from '@data-stores/psql/config-driven/0635-00-06-seed-autotagger-agent-classifier'
import sql from 'sql-template-strings'

export async function reseedPrompts(query: QueryExecutor, classifierId: string) {
  await loadSqlParserModule()
  for (const statement of splitSqlStatements(generateSeed())) {
    await query(`/* reseedAgentPrompts */ ${statement}`)
  }
  return promptHistory(query, classifierId)
}

export async function promptHistory(query: QueryExecutor, classifierId: string) {
  const { rows } = await query<{
    id: string
    prompt: string
    model_class: string
    model_version: string | null
    active: boolean
  }>(sql`/* agentPublicationHistory */
 SELECT id,prompt,model_class,model_version,activated_at IS NOT NULL AND deactivated_at IS NULL AND deleted_at IS NULL AS active
 FROM classifier_prompt_versions WHERE classifier_id=${classifierId} ORDER BY id LIMIT 100`)
  return rows
}
export async function deactivatePrompt(query: QueryExecutor, id: string) {
  await query(
    sql`/* deactivatePublishedPrompt */ UPDATE classifier_prompt_versions SET deactivated_at=CURRENT_TIMESTAMP WHERE id=${id}`,
  )
}
export async function promptReceipt(query: QueryExecutor, agent: string, revision: string) {
  const { rows } = await query<{
    prompt_version_id: string
    resolved_model: string
  }>(sql`/* agentPublicationReceipt */
 SELECT prompt_version_id,resolved_model FROM ai_usage_records WHERE agent_slug=${agent} AND prompt_version_id=${revision} LIMIT 1`)
  return rows[0]
}

// The winner must commit for the competing UPDATE to finish. Keep those writes
// off the shared agent prompt while exercising the same partial unique index.
export async function createPromptRace(revisionId: string) {
  const schema = await createPrivateRaceSchema()
  async function scope(query: TransactionQuery) {
    await query(`/* scopePromptRace */ SET LOCAL search_path TO ${schema}, pg_catalog, public`)
  }
  await withCommittedPostgresTransactionForTest(async query => {
    await query(`/* createPromptRace */ CREATE TABLE ${schema}.classifier_prompt_versions
      (LIKE public.classifier_prompt_versions INCLUDING ALL)`)
    await scope(query)
    await query(sql`/* seedPromptRace */
      INSERT INTO classifier_prompt_versions
        (id, classifier_id, prompt, model_class, model_version,
         default_lower_threshold, default_upper_threshold, activated_at)
      SELECT id, classifier_id, prompt, model_class, model_version,
             default_lower_threshold, default_upper_threshold, activated_at
      FROM public.classifier_prompt_versions WHERE id = ${revisionId}`)
  })
  return scope
}
