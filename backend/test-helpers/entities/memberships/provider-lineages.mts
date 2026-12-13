import { read, write, type QueryExecutor } from '@data-stores/psql'
import type { MembershipProviderSourceIdentity } from '../../../services/memberships/create-types.mts'
import sql from 'sql-template-strings'

export async function createTestMembershipProviderLineage(
  sourceIdentity: MembershipProviderSourceIdentity,
): Promise<string> {
  const { rows } = await write<{ id: string }>(sql`/* createTestMembershipProviderLineage */
    INSERT INTO membership_provider_lineages (
      membership_provider_context_id, provider_lineage_id, provider_account_id
    ) VALUES (
      fn_upsert_membership_provider_context_id(${sourceIdentity.provider}, ${sourceIdentity.environment}, ${sourceIdentity.applicationId}),
      ${sourceIdentity.providerLineageId}, ${sourceIdentity.providerAccountId ?? null}
    ) RETURNING id`)
  return rows[0].id
}

export async function bindTestMembershipProviderLineageAccount(
  lineageId: string,
  accountId: string,
): Promise<void> {
  const { rowCount } = await write(sql`/* bindTestMembershipProviderLineageAccount */
    UPDATE membership_provider_lineages SET provider_account_id = ${accountId}
    WHERE id = ${lineageId} AND provider_account_id IS NULL`)
  if (rowCount !== 1) throw new Error('Expected an unbound membership provider lineage')
}

export async function getTestMembershipProviderLineageAccountId(
  sourceIdentity: MembershipProviderSourceIdentity,
): Promise<string | null> {
  const { rows } = await read<{ provider_account_id: string | null }>(
    sql`/* getTestMembershipProviderLineageAccountId */
      SELECT lineage.provider_account_id FROM membership_provider_lineages lineage
      JOIN membership_provider_contexts context ON context.id = lineage.membership_provider_context_id
      WHERE context.provider = ${sourceIdentity.provider} AND context.environment = ${sourceIdentity.environment}
        AND context.application_id = ${sourceIdentity.applicationId}
        AND lineage.provider_lineage_id = ${sourceIdentity.providerLineageId}`,
  )
  return rows[0]?.provider_account_id ?? null
}

export async function runTestMembershipProviderWrite<T>(
  operation: (query: QueryExecutor) => Promise<T>,
): Promise<T> {
  return operation(write)
}
