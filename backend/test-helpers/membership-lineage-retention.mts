import { advisoryLockPool, beginTransaction, write } from '@data-stores/psql'
import sql from 'sql-template-strings'

export async function seedReleasedLineageBindings(
  sourceId: string,
  userId: string | null,
  boundAt: Date,
  expiringId: string,
  recentId: string,
  cutoff: Date,
  tiedId: string | null = null,
): Promise<string> {
  const { rows } = await write<{ membership_provider_lineage_id: string }>(
    sql`/* seedReleasedLineageBindings */
      INSERT INTO membership_lineage_bindings (
        id, membership_provider_lineage_id, user_id, bound_at, released_at, release_reason
      )
      SELECT fixture.id, source.membership_provider_lineage_id, ${userId}, ${boundAt},
        fixture.released_at, 'retention_fixture'
      FROM membership_sources source
      CROSS JOIN (VALUES (${expiringId}::uuid, ${boundAt}::timestamptz + interval '1 microsecond'),
        (${tiedId}::uuid, ${boundAt}::timestamptz + interval '1 microsecond'),
        (${recentId}::uuid, ${cutoff}::timestamptz)) AS fixture(id, released_at)
      WHERE source.id = ${sourceId} AND fixture.id IS NOT NULL
      RETURNING membership_provider_lineage_id`,
  )
  return rows[0]!.membership_provider_lineage_id
}

export async function seedLineageBindingRefundAttribution(
  bindingId: string,
  membershipId: string,
  userId: string,
  changeId: string,
): Promise<void> {
  await write(sql`/* seedLineageBindingRefundAttribution */
    INSERT INTO membership_refund_attributions (
      membership_lineage_binding_id, membership_id, user_id, latest_change_id
    ) VALUES (${bindingId}, ${membershipId}, ${userId}, ${changeId})`)
}

export async function retireLineageBindingRefundAttribution(
  bindingId: string,
  membershipId: string,
): Promise<number> {
  const { rowCount } = await write(sql`/* retireTestLineageBindingRefundAttribution */
    DELETE FROM membership_refund_attributions WHERE membership_lineage_binding_id = ${bindingId}
      AND membership_id = ${membershipId}`)
  return rowCount ?? 0
}

export async function attemptDirectLineageBindingDelete(id: string): Promise<void> {
  await write(sql`/* attemptDirectLineageBindingDelete */
    DELETE FROM membership_lineage_bindings WHERE id = ${id}`)
}

export async function attemptFlaggedLineageBindingDelete(id: string): Promise<void> {
  await using query = await beginTransaction()
  await query(sql`/* enableTestLineageBindingRetentionDelete */
    SELECT set_config('app.history_retention_cleanup', 'on', true)`)
  await query(sql`/* attemptFlaggedLineageBindingDelete */
    DELETE FROM membership_lineage_bindings WHERE id = ${id}`)
}

export async function withLockedLineageBindingProvider<T>(
  lineageId: string,
  operation: () => Promise<T>,
): Promise<T> {
  await using provider = await beginTransaction({ client: advisoryLockPool })
  await provider(sql`/* lockTestLineageBindingProviderLineage */
    SELECT id FROM membership_provider_lineages WHERE id = ${lineageId}
    -- lock-reason: the binding retention integration test holds the lineage through the sweep.
    FOR UPDATE`)
  const result = await operation()
  await provider.commit()
  return result
}

export async function readRemainingLineageBindingIds(ids: string[]): Promise<string[]> {
  const { rows } = await write<{ id: string }>(sql`/* readTestLineageBindingRetention */
    SELECT id FROM membership_lineage_bindings WHERE id = ANY(${ids}::uuid[]) ORDER BY id`)
  return rows.map(row => row.id)
}
