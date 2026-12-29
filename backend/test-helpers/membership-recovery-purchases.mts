import { write, type QueryExecutor } from '@data-stores/psql'
import sql from 'sql-template-strings'

// Adjacent ids keep unrelated purchases out of a test's frozen cursor range.
export async function addRecoveryPurchases(
  sourceId: string,
  ids: string[],
  query: QueryExecutor = write,
) {
  await query(sql`/* addRecoveryPurchases */
    WITH purchases AS (
      INSERT INTO membership_provider_lineages (id, membership_provider_context_id, provider_lineage_id)
      SELECT purchase.id, lineage.membership_provider_context_id, purchase.id::text
      FROM membership_sources source
      JOIN membership_provider_lineages lineage ON lineage.id = source.membership_provider_lineage_id
      CROSS JOIN unnest(${ids}::uuid[]) purchase(id)
      WHERE source.id = ${sourceId}
      RETURNING id
    ), sources AS (
      INSERT INTO membership_sources (id, user_id, source_kind, membership_provider_lineage_id)
      SELECT purchases.id, source.user_id, 'direct', purchases.id
      FROM purchases CROSS JOIN membership_sources source WHERE source.id = ${sourceId}
      RETURNING id
    )
    INSERT INTO membership_source_states (membership_source_id, source_kind,
      membership_provider_lineage_id, membership_product_id, effective_at)
    SELECT sources.id, 'direct', sources.id, state.membership_product_id, CURRENT_TIMESTAMP
    FROM sources CROSS JOIN membership_source_states state WHERE state.membership_source_id = ${sourceId}`)
}
