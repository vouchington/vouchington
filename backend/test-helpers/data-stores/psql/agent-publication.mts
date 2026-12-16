import { loadSqlParserModule, splitSqlStatements } from '@vouchington/postgres'
import type { QueryExecutor } from '@data-stores/psql'
import generateSeed from '@data-stores/psql/config-driven/0635-00-06-seed-autotagger-agent-classifier'
import sql from 'sql-template-strings'

export async function reseedPrompts(query: QueryExecutor, classifierId: string) {
  await loadSqlParserModule()
  for (const statement of splitSqlStatements(generateSeed())) {
    await query(`/* reseedAgentPrompts */ ${statement}`)
  }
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
