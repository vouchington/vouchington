import { beginTransaction, write } from '@data-stores/psql'
import sql from 'sql-template-strings'

export async function seedReleasedLineageBindings(
  sourceId: string,
  userId: string,
  boundAt: Date,
  expiringId: string,
  recentId: string,
  cutoff: Date,
): Promise<string> {
  const { rows } = await write<{ membership_provider_lineage_id: string }>(
    sql`/* seedReleasedLineageBindings */
      INSERT INTO membership_lineage_bindings (
        id, membership_provider_lineage_id, user_id, bound_at, released_at, release_reason
      )
      SELECT fixture.id, source.membership_provider_lineage_id, ${userId}, ${boundAt},
        fixture.released_at, 'retention_fixture'
      FROM membership_sources source
      CROSS JOIN (VALUES (${expiringId}::uuid, ${boundAt}::timestamptz),
        (${recentId}::uuid, ${cutoff}::timestamptz)) AS fixture(id, released_at)
      WHERE source.id = ${sourceId}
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
): Promise<void> {
  await write(sql`/* retireTestLineageBindingRefundAttribution */
    DELETE FROM membership_refund_attributions WHERE membership_lineage_binding_id = ${bindingId}
      AND membership_id = ${membershipId}`)
}

export async function attemptDirectLineageBindingDelete(id: string): Promise<void> {
  await write(sql`/* attemptDirectLineageBindingDelete */
    DELETE FROM membership_lineage_bindings WHERE id = ${id}`)
}

export async function withLockedLineageBindingParents<T>(
  userId: string,
  lineageId: string,
  operation: () => Promise<T>,
): Promise<T> {
  await using parents = await beginTransaction()
  await parents(sql`/* lockTestLineageBindingUser */
    SELECT id FROM users WHERE id = ${userId}
    -- lock-reason: the binding retention integration test holds the user through the sweep.
    FOR UPDATE`)
  await parents(sql`/* lockTestLineageBindingProviderLineage */
    SELECT id FROM membership_provider_lineages WHERE id = ${lineageId}
    -- lock-reason: the binding retention integration test holds the lineage through the sweep.
    FOR UPDATE`)
  const result = await operation()
  await parents.commit()
  return result
}

export async function readRemainingLineageBindingIds(ids: string[]): Promise<string[]> {
  const { rows } = await write<{ id: string }>(sql`/* readTestLineageBindingRetention */
    SELECT id FROM membership_lineage_bindings WHERE id = ANY(${ids}::uuid[]) ORDER BY id`)
  return rows.map(row => row.id)
}
