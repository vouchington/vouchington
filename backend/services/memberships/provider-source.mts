import type { QueryExecutor } from '@data-stores/psql'
import sql from 'sql-template-strings'
import type {
  CreateProviderMembershipSourceOptions,
  MembershipProviderSourceKind,
} from './create-types.mts'
import { getOrCreateProviderContextId } from './provider-context.mts'

export class ProviderMembershipSourceConflictError extends Error {
  override readonly name: string = 'ProviderMembershipSourceConflictError'
}

export async function createProviderMembershipSource<
  SourceKind extends MembershipProviderSourceKind,
>(
  options: CreateProviderMembershipSourceOptions & { sourceKind: SourceKind },
  query: QueryExecutor,
): Promise<{
  id: string
  kind: SourceKind
  bindingId: string
  lineageId: string
}> {
  const lineage = await getOrCreateProviderLineage(options, query)
  assertProviderAccountMatches(lineage.provider_account_id, options)
  const { binding, source } = await createProviderSourceRecords(options, lineage.id, query)
  return { id: source.id, kind: options.sourceKind, bindingId: binding.id, lineageId: lineage.id }
}

async function createProviderSourceRecords(
  options: CreateProviderMembershipSourceOptions,
  lineageId: string,
  query: QueryExecutor,
) {
  const binding = await getOrCreateProviderLineageBinding(options, lineageId, query)
  const source = await createOrLockProviderSource(options, lineageId, query)
  return { binding, source }
}

async function getOrCreateProviderLineage(
  options: CreateProviderMembershipSourceOptions,
  query: QueryExecutor,
): Promise<{ id: string; provider_account_id: string | null }> {
  const { sourceIdentity } = options
  const contextId = await getOrCreateProviderContextId(
    {
      provider: sourceIdentity.provider,
      environment: sourceIdentity.environment,
      applicationId: sourceIdentity.applicationId,
    },
    query,
  )
  const { rows: insertedRows } = await query(sql`/* createMembership: provider lineage */
    INSERT INTO membership_provider_lineages (
      membership_provider_context_id, provider_lineage_id, provider_account_id
    ) VALUES (
      ${contextId}, ${sourceIdentity.providerLineageId}, ${sourceIdentity.providerAccountId ?? null}
    ) ON CONFLICT (membership_provider_context_id, provider_lineage_id)
    DO NOTHING
    RETURNING id, provider_account_id`)
  const inserted = insertedRows[0] as { id: string; provider_account_id: string | null } | undefined
  if (inserted) return inserted
  const { rows } = await query(sql`/* createMembership: find provider lineage */
    SELECT id, provider_account_id FROM membership_provider_lineages
    WHERE membership_provider_context_id = ${contextId}
      AND provider_lineage_id = ${sourceIdentity.providerLineageId}
`)
  return rows[0] as { id: string; provider_account_id: string | null }
}

function assertProviderAccountMatches(
  providerAccountId: string | null,
  options: CreateProviderMembershipSourceOptions,
): void {
  if (
    options.sourceIdentity.providerAccountId !== undefined &&
    providerAccountId !== options.sourceIdentity.providerAccountId
  )
    throw new ProviderMembershipSourceConflictError(
      'Provider lineage account does not match the incoming evidence',
    )
}

async function getOrCreateProviderLineageBinding(
  options: CreateProviderMembershipSourceOptions,
  lineageId: string,
  query: QueryExecutor,
): Promise<{ id: string }> {
  await query(sql`/* createMembership: bind provider lineage */
    INSERT INTO membership_lineage_bindings (
      membership_provider_lineage_id, user_id, source_kind
    ) VALUES (
      ${lineageId}, ${options.userId}, ${options.sourceKind}
    )
    ON CONFLICT DO NOTHING`)
  const { rows } =
    options.sourceKind === 'direct'
      ? await query(sql`/* createMembership: find provider binding */
          SELECT id, user_id FROM membership_lineage_bindings
          WHERE membership_provider_lineage_id = ${lineageId}
            AND source_kind = 'direct'
            AND released_at IS NULL`)
      : await query(sql`/* createMembership: find provider binding */
          SELECT id, user_id FROM membership_lineage_bindings
          WHERE membership_provider_lineage_id = ${lineageId}
            AND source_kind = 'family'
            AND released_at IS NULL
            AND user_id = ${options.userId}`)
  const binding = rows[0] as { id: string; user_id: string } | undefined
  if (binding?.user_id !== options.userId)
    throw new ProviderMembershipSourceConflictError('Provider lineage is bound to another account')
  return binding
}

async function createOrLockProviderSource(
  options: CreateProviderMembershipSourceOptions,
  lineageId: string,
  query: QueryExecutor,
): Promise<{ id: string; user_id: string | null; source_kind: MembershipProviderSourceKind }> {
  await query(sql`/* createMembership: provider source */
    INSERT INTO membership_sources (user_id, source_kind, membership_provider_lineage_id)
    VALUES (${options.userId}, ${options.sourceKind}, ${lineageId}) ON CONFLICT DO NOTHING`)
  type SourceRow = {
    id: string
    user_id: string | null
    source_kind: MembershipProviderSourceKind
  }
  const { rows } =
    options.sourceKind === 'direct'
      ? await query<SourceRow>(sql`/* createMembership: lock provider source */
          SELECT id, user_id, source_kind FROM membership_sources
          WHERE membership_provider_lineage_id = ${lineageId}
            AND source_kind = 'direct'
          -- lock-reason: prevents: a concurrent provider observation from advancing source state between source ownership validation and projection; writer: lockAndCreateProviderObservationSource
          FOR UPDATE`)
      : await query<SourceRow>(sql`/* createMembership: lock provider source */
          SELECT id, user_id, source_kind FROM membership_sources
          WHERE membership_provider_lineage_id = ${lineageId}
            AND source_kind = 'family'
            AND user_id = ${options.userId}
          -- lock-reason: prevents: a concurrent provider observation from advancing source state between source ownership validation and projection; writer: lockAndCreateProviderObservationSource
          FOR UPDATE`)
  let source = rows[0]
  if (options.sourceKind === 'direct' && source?.user_id === null) {
    const { rows: reboundRows } =
      await query<SourceRow>(sql`/* createMembership: rebind released provider source */
      UPDATE membership_sources
      SET user_id = ${options.userId}
      WHERE id = ${source.id} AND user_id IS NULL
      RETURNING id, user_id, source_kind`)
    source = reboundRows[0]
  }
  if (!source || source.user_id !== options.userId || source.source_kind !== options.sourceKind)
    throw new ProviderMembershipSourceConflictError('Provider source belongs to another account')
  return source
}
