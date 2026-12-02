import { randomInt } from 'node:crypto'
import { beginTransaction, write } from '@data-stores/psql'
import { seedUuidAtTimestamp } from './common.mts'
import { seedCopyrightEmailIntakeRows } from './copyright-email-intake-rows.mts'

const deliveryCount = 600
const analyze = `/* analyzeCopyrightDeliverySources */
  ANALYZE copyright_notice_delivery_work_items, copyright_notice_email_intake_receipts,
    copyright_notice_email_intakes`

export async function seedCopyrightDeliveryErasedSources() {
  // Keep this cohort ahead of the case-owned recovery fixture and the shared seed.
  const timestamp = randomInt(1, 86_400_000)
  const ids = Array.from({ length: deliveryCount }, (_, i) => seedUuidAtTimestamp(timestamp, i))
  const erasedIds = ids.filter((_, i) => i % 5 === 0)
  const retiredIds = ids.filter((_, i) => i % 10 === 0)
  const erasedPendingId = ids[5]!
  const erasedExpiredId = ids[15]!
  const liveId = ids[1]!
  await using query = await beginTransaction()
  await seedCopyrightEmailIntakeRows(query, ids, new Date(timestamp), 'explain-delivery-source/')
  await query(
    `/* seedCopyrightDeliveryErasedSources:work */
    WITH work AS (
      INSERT INTO copyright_notice_delivery_work_items
        (id, copyright_notice_email_intake_receipt_id, recipient_role, delivery_kind,
         channel, idempotency_key, body_ciphertext, available_at,
         leased_at, lease_expires_at, delivery_attempted_at, attempt_count)
      SELECT id, id, 'correspondent', 'email_intake_rejected',
        'email', 'explain-delivery-source/' || id, 'v1:explain-reply', '-infinity'::timestamptz,
        CASE WHEN id = $2::uuid THEN CURRENT_TIMESTAMP - interval '1 hour' END,
        CASE WHEN id = $2::uuid THEN CURRENT_TIMESTAMP - interval '30 minutes' END,
        CASE WHEN id = $2::uuid THEN CURRENT_TIMESTAMP - interval '1 hour' END,
        CASE WHEN id = $2::uuid THEN 5 ELSE 0 END
      FROM unnest($1::uuid[]) AS item(id)
      RETURNING id
    )
    INSERT INTO copyright_notice_delivery_recipients
      (copyright_notice_delivery_work_item_id, email_ciphertext)
    SELECT id, 'v1:explain-recipient' FROM work`,
    [ids, erasedExpiredId],
  )
  await query(`/* permitCopyrightDeliverySourceFixtureRetirement */
    SELECT set_config('app.copyright_retention_erasure', 'on', true),
      set_config('app.copyright_operational_retention', 'on', true)`)
  // Half of the erased cohort has completed erasure. The rest isolates the liveness
  // guard with a retained pointer and a delivery whose transport state still matches.
  await query(
    `/* seedCopyrightDeliveryErasedSources:markers */
    UPDATE copyright_notice_email_intake_receipts SET erased_at = CURRENT_TIMESTAMP
    WHERE id = ANY($1::uuid[])`,
    [erasedIds],
  )
  await query(
    `/* seedCopyrightDeliveryErasedSources:retired */
    UPDATE copyright_notice_delivery_work_items
    SET intake_source_retired_at = CURRENT_TIMESTAMP, source_live_intake_id = NULL
    WHERE id = ANY($1::uuid[])`,
    [retiredIds],
  )
  await query(
    `/* seedCopyrightDeliveryErasedSources:erasedIntakes */
    DELETE FROM copyright_notice_email_intakes WHERE id = ANY($1::uuid[])`,
    [retiredIds],
  )
  await query(
    `/* seedCopyrightDeliveryErasedSources:erasedStorage */
    DELETE FROM copyright_notice_storage_objects WHERE id = ANY($1::uuid[])`,
    [retiredIds],
  )
  await query(analyze)
  await query.commit()

  return {
    liveIds: ids.filter((_, i) => i % 5 !== 0),
    erasedPendingId,
    erasedExpiredId,
    liveId,
    seededRows: {
      copyright_notice_delivery_work_items: ids.length,
      copyright_notice_email_intake_receipts: ids.length,
      copyright_notice_email_intakes: ids.length - retiredIds.length,
    },
    readClaimState: (id: string) =>
      write<{ id: string; state: string; attempt_count: number; has_lease: boolean }>(
        `/* inspectCopyrightDeliveryClaimFixture */
        SELECT id, state, attempt_count, lease_token IS NOT NULL AS has_lease
        FROM copyright_notice_delivery_work_items WHERE id = $1::uuid`,
        [id],
      ).then(({ rows }) => rows[0]),
    resetLiveClaim: () => resetLiveClaim(liveId),
    cleanup: () => cleanup(ids),
  }
}

async function resetLiveClaim(id: string): Promise<void> {
  await using query = await beginTransaction()
  await query(`/* permitCopyrightDeliveryClaimFixtureReset */
    SELECT set_config('app.copyright_operational_retention', 'on', true)`)
  await query(
    `/* resetCopyrightDeliveryClaimFixture */
    UPDATE copyright_notice_delivery_work_items
    SET leased_at = NULL, delivery_attempted_at = NULL, attempt_count = 0,
      available_at = '-infinity'::timestamptz
    WHERE id = $1::uuid`,
    [id],
  )
  await query(
    `/* cleanupCopyrightDeliveryClaimFixtureAttempts */
    DELETE FROM copyright_notice_delivery_attempts WHERE work_item_id = $1::uuid`,
    [id],
  )
  await query.commit()
}

async function cleanup(ids: string[]): Promise<void> {
  await using query = await beginTransaction()
  // This is a fixture-only purge. Every delete is restricted to the IDs seeded above.
  await query(
    `/* scopeCopyrightDeliverySourceFixtureCleanup */
    SELECT set_config('app.copyright_case_purge_notice_id', $1::uuid::text, true),
      set_config('app.copyright_case_purge_table', 'copyright_notice_delivery_recipients', true),
      set_config('app.copyright_operational_retention', 'on', true)`,
    [ids[0]],
  )
  await query(
    `/* cleanupCopyrightDeliverySourceRecipients */
    DELETE FROM copyright_notice_delivery_recipients
    WHERE copyright_notice_delivery_work_item_id = ANY($1::uuid[])`,
    [ids],
  )
  await query(`/* scopeCopyrightDeliverySourceWorkCleanup */
    SELECT set_config('app.copyright_case_purge_table', 'copyright_notice_delivery_work_items', true)`)
  await query(
    `/* cleanupCopyrightDeliverySourceWork */
    DELETE FROM copyright_notice_delivery_work_items WHERE id = ANY($1::uuid[])`,
    [ids],
  )
  await query(
    `/* cleanupCopyrightDeliverySourceIntakes */
    DELETE FROM copyright_notice_email_intakes WHERE id = ANY($1::uuid[])`,
    [ids],
  )
  await query(
    `/* cleanupCopyrightDeliverySourceStorage */
    DELETE FROM copyright_notice_storage_objects WHERE id = ANY($1::uuid[])`,
    [ids],
  )
  // The immutable replay receipt anchors survive.
  await query(analyze)
  await query.commit()
}
