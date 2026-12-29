import type { QueryExecutor } from '@data-stores/psql'
import sql from 'sql-template-strings'
import { recoveryEligibility } from './source-recovery-context.mts'

const NIL_UUID = '00000000-0000-0000-0000-000000000000'

export async function findSourcesAfterCursor(
  query: QueryExecutor,
  cursor: string | null,
  upperBound: string,
  limit: number,
) {
  // Project eligibility so even a page with no jobs has a last scanned id.
  // The unique user/context key and one state per source give at most one match.
  const { rows } = await query<{ id: string; eligible: boolean | null }>(
    sql`/* findRecoverableMicrosoftStoreSourceJobs.sources */
      SELECT source.id, (
        SELECT TRUE
        FROM membership_microsoft_store_credentials credential
        JOIN membership_source_states state ON state.membership_source_id = source.id
        WHERE credential.user_id = source.user_id
          AND credential.membership_provider_context_id = (
            SELECT lineage.membership_provider_context_id FROM membership_provider_lineages lineage
            WHERE lineage.id = source.membership_provider_lineage_id
          )`.append(recoveryEligibility()).append(sql`) AS eligible
      FROM membership_sources source
      WHERE source.provider = 'microsoft_store' AND source.source_kind = 'direct' AND source.user_id IS NOT NULL
        AND source.id > ${cursor ?? NIL_UUID}::UUID AND source.id <= ${upperBound}::UUID
      ORDER BY source.id LIMIT ${limit}`),
  )
  return rows
}

export async function findSourceSweepUpperBound(query: QueryExecutor): Promise<string | null> {
  const { rows } = await query<{ id: string }>(
    sql`/* findMicrosoftStoreSourceRecoverySweepUpperBound */
      SELECT id FROM membership_sources
      WHERE provider = 'microsoft_store' AND source_kind = 'direct' AND user_id IS NOT NULL
      ORDER BY id DESC LIMIT 1`,
  )
  return rows[0]?.id ?? null
}
