import { beginTransaction } from '@data-stores/psql'
import { isSerializationFailure } from '@modules/utils/serialization-conflict'
import sql from 'sql-template-strings'
import { historyCutoffFor } from './cleanup-history-cutoffs.mts'
import { getRetentionCutoffDate } from './cleanup-options.mts'

export type MembershipProviderEvidenceCleanupOptions = {
  kind: 'rejected' | 'verified'
  now?: Date
  after?: { at: string; id: string }
  recordIds?: readonly string[]
}

export type MembershipProviderEvidenceCleanupPage = {
  scanned: number
  deleted: number
  next: MembershipProviderEvidenceCleanupOptions['after'] | null
  deferred: boolean
}

export async function cleanupMembershipProviderEvidence(
  pageSize: number,
  { kind, now = new Date(), after, recordIds }: MembershipProviderEvidenceCleanupOptions,
): Promise<MembershipProviderEvidenceCleanupPage> {
  const windowColumn = kind === 'rejected' ? sql`evidence.rejected_at` : sql`evidence.received_at`
  const windowFilter =
    kind === 'rejected'
      ? sql`evidence.rejected_at <= ${getRetentionCutoffDate(30, now)}`
      : sql`evidence.verified_at IS NOT NULL AND evidence.received_at < ${historyCutoffFor('membership_changes', now)}`
  const cursorFilter = after
    ? sql` AND (`
        .append(windowColumn)
        .append(sql`, evidence.id) > (${after.at}::timestamptz, ${after.id}::uuid)`)
    : sql``
  const scopeFilter = recordIds ? sql` AND evidence.id = ANY(${[...recordIds]}::uuid[])` : sql``

  // Both sides of the RESTRICT relationship retire in one statement. The dependency on
  // retired_observations orders their deletes before the evidence delete.
  // Keep the reference checks as keyed subqueries so an anti-join cannot scan a child table.
  const statement = sql`/* cleanupMembershipProviderEvidence */
    WITH page AS MATERIALIZED (
      SELECT evidence.id, `
    .append(windowColumn)
    .append(sql` AS window_at
      FROM membership_provider_evidence_records evidence
      WHERE `)
    .append(windowFilter)
    .append(cursorFilter)
    .append(scopeFilter)
    .append(sql`
      ORDER BY `)
    .append(windowColumn).append(sql`, evidence.id
      LIMIT ${pageSize}
    ), eligible AS MATERIALIZED (
      SELECT page.id, observation.id AS observation_id
      FROM page
      LEFT JOIN LATERAL (
        SELECT id FROM membership_provider_observations
        WHERE membership_provider_evidence_record_id = page.id LIMIT 1
      ) observation ON true
      WHERE NOT EXISTS (
        SELECT 1 FROM membership_source_states state
        WHERE state.membership_provider_observation_id = observation.id
        OFFSET 0
      ) AND NOT EXISTS (
        SELECT 1 FROM membership_renewal_price_increase_notification_work_items notice
        WHERE notice.membership_provider_observation_id = observation.id
        OFFSET 0
      ) AND NOT EXISTS (
        SELECT 1 FROM membership_verifications verification
        WHERE verification.membership_provider_evidence_record_id = page.id
        OFFSET 0
      ) AND NOT EXISTS (
        SELECT 1 FROM membership_changes change
        WHERE change.membership_provider_evidence_record_id = page.id
        OFFSET 0
      ) AND NOT EXISTS (
        SELECT 1 FROM membership_google_play_acknowledgments acknowledgment
        WHERE acknowledgment.membership_provider_evidence_record_id = page.id
        OFFSET 0
      )
    ), retired_observations AS (
      DELETE FROM membership_provider_observations observation USING eligible
      WHERE observation.id = eligible.observation_id
      RETURNING observation.id
    ), retired_evidence AS (
      DELETE FROM membership_provider_evidence_records evidence USING eligible
      WHERE evidence.id = eligible.id
        AND (eligible.observation_id IS NULL OR EXISTS (
          SELECT 1 FROM retired_observations WHERE id = eligible.observation_id
        ))
      RETURNING evidence.id
    )
    SELECT page.id, page.window_at::text AS at, retired_evidence.id IS NOT NULL AS deleted
    FROM page LEFT JOIN retired_evidence USING (id)
    ORDER BY page.window_at, page.id`)

  try {
    await using query = await beginTransaction({ serializable: true })
    await query(
      sql`/* permitMembershipProviderEvidenceRetention */ SET LOCAL app.membership_provider_evidence_retention = 'on'`,
    )
    const { rows } = await query<{ id: string; at: string; deleted: boolean }>(statement)
    await query.commit()
    const last = rows.at(-1)
    return {
      scanned: rows.length,
      deleted: rows.filter(row => row.deleted).length,
      next: last && rows.length === pageSize ? { at: last.at, id: last.id } : null,
      deferred: false,
    }
  } catch (err) {
    if (!isSerializationFailure(err)) throw err
    return { scanned: 0, deleted: 0, next: null, deferred: true }
  }
}
