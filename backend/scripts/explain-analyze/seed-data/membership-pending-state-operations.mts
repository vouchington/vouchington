import assert from 'node:assert/strict'
import type { TransactionQuery } from '@data-stores/psql'
import sql from 'sql-template-strings'

export async function seedPendingStateOperationExtras(
  query: TransactionQuery,
  options: {
    ownSourceIds: string[]
    ownRows: number
    historyIds: string[]
    noiseAnchorIds: string[]
    timestampTag: string
  },
): Promise<void> {
  const { ownSourceIds, ownRows, historyIds, noiseAnchorIds, timestampTag } = options
  const inserted = await query(sql`/* seedMembershipPendingStateCapacity:completedHistory */
    WITH own_sources AS (
      -- Each seeded pending operation reuses its membership_source_id as id.
      SELECT membership_source_id, membership_provider_lineage_id, membership_lineage_binding_id,
        membership_provider_context_id, row_number() OVER (ORDER BY id) AS slot
      FROM membership_operations
      WHERE membership_source_id = ANY(${ownSourceIds}::uuid[])
    )
    INSERT INTO membership_operations (id, membership_source_id, membership_provider_lineage_id,
      membership_lineage_binding_id, membership_provider_context_id, operation_kind,
      idempotency_key, completed_at)
    SELECT history.id, own_sources.membership_source_id, own_sources.membership_provider_lineage_id,
      own_sources.membership_lineage_binding_id, own_sources.membership_provider_context_id,
      'cancel_source', 'explain-pending-completed-' || history.id, CURRENT_TIMESTAMP
    FROM unnest(${historyIds}::uuid[]) WITH ORDINALITY AS history(id, ordinal)
    JOIN own_sources ON own_sources.slot = 1 + ((history.ordinal - 1) % ${ownRows}::int)`)
  assert.equal(inserted.rowCount, historyIds.length)

  // Keep membership_operations large enough for a hash join when this domain runs without payment-ledger-retention.
  const { rows: opCounts } = await query<{ count: number }>(
    sql`/* seedMembershipPendingStateCapacity:operationCount */ SELECT count(*)::int AS count FROM membership_operations`,
  )
  if ((opCounts[0]?.count ?? 0) < 5_000) {
    await query(sql`/* seedMembershipPendingStateCapacity:operationNoise */
      WITH anchors AS (
        SELECT membership_source_id, membership_provider_lineage_id,
          membership_lineage_binding_id, membership_provider_context_id
        FROM membership_operations
        WHERE id = ANY(${noiseAnchorIds}::uuid[])
      )
      INSERT INTO membership_operations (
        membership_source_id, membership_provider_lineage_id, membership_lineage_binding_id,
        membership_provider_context_id, operation_kind, idempotency_key, failed_at, failure_message)
      SELECT anchors.membership_source_id, anchors.membership_provider_lineage_id,
        anchors.membership_lineage_binding_id, anchors.membership_provider_context_id,
        'cancel_source',
        'explain-pending-noise-' || ${timestampTag} || '-' || anchors.membership_source_id || '-' || n,
        CURRENT_TIMESTAMP, 'Synthetic explain noise'
      FROM anchors CROSS JOIN generate_series(1, 500) AS n`)
  }
}
