import assert from 'node:assert/strict'
import { beginTransaction } from '@data-stores/psql'
import { upsertMediaTypes } from '@services/urls/media-types'
import sql from 'sql-template-strings'
import { seedUser } from '../run-support.mts'
import { seedUuidAtTimestamp } from '../seed-data/common.mts'
import type { CaselessSeedCounts } from './copyright-repeat-review-retention-seed.mts'

const STEP_MS = 60_000
const OLD_EPOCH = Date.UTC(2000, 0, 1)
const RECENT_EPOCH = Date.UTC(2002, 0, 1)

export async function seedDeliveryReplayRetentionCorpus(
  pageSize: number,
): Promise<CaselessSeedCounts> {
  const oldCount = pageSize * 2 + 1
  const recentCount = pageSize * 40
  const oldIds = Array.from({ length: oldCount }, (_, i) =>
    seedUuidAtTimestamp(OLD_EPOCH + i * STEP_MS, 200_000 + i),
  )
  const oldDates = Array.from({ length: oldCount }, (_, i) => new Date(OLD_EPOCH + i * STEP_MS))
  const recentSharedId = seedUuidAtTimestamp(RECENT_EPOCH, 300_000)
  const intakeIds = [...oldIds, recentSharedId]
  const intakeDates = [...oldDates, new Date(RECENT_EPOCH)]
  const unerasedSet = new Set<number>()
  const pendingSet = new Set<number>()
  const heldSet = new Set<number>()
  let protectedFirstPage = 0
  let protectedSecondPage = 0
  for (let i = 0; i < oldCount; i++) {
    if (i % 4 !== 0) continue
    if (i < pageSize) protectedFirstPage += 1
    else if (i < pageSize * 2) protectedSecondPage += 1
    if (i % 12 === 0) unerasedSet.add(i)
    else if (i % 12 === 4) pendingSet.add(i)
    else heldSet.add(i)
  }

  await using query = await beginTransaction()
  const mediaTypeId = await upsertMediaTypes('message/rfc822', { query })
  assert(mediaTypeId)

  await query(sql`/* seedDeliveryReplayStorage */
    INSERT INTO copyright_notice_storage_objects (id, storage_key)
    SELECT id, 'explain-replay-' || id::text FROM unnest(${intakeIds}::uuid[]) AS s(id)`)
  await query(sql`/* enableDeliveryReplaySeedErasure */
    SET LOCAL app.copyright_retention_erasure = 'on'`)
  await query(sql`/* seedDeliveryReplayIntakes */
    INSERT INTO copyright_notice_email_intakes (
      id, amazon_ses_message_id, raw_sha256, raw_storage_key_sha256, raw_storage_object_id,
      raw_byte_size, received_at, raw_media_type_id, spf_verdict, dkim_verdict, dmarc_verdict,
      spam_verdict, virus_verdict, erased_at
    )
    SELECT id, 'explain-replay-' || id::text, sha256(id::text::bytea),
      sha256(id::text::bytea), id, 12, received_at, ${mediaTypeId},
      'pass', 'pass', 'pass', 'pass', 'pass',
      CASE WHEN is_unerased THEN NULL ELSE received_at END
    FROM unnest(
      ${intakeIds}::uuid[],
      ${intakeDates}::timestamptz[],
      ${intakeIds.map((_, i) => unerasedSet.has(i))}::boolean[]
    ) AS f(id, received_at, is_unerased)`)

  const erasedIds = intakeIds.filter((_, i) => !unerasedSet.has(i))
  await query(sql`/* unlinkDeliveryReplayErasedStorage */
    UPDATE copyright_notice_email_intakes SET raw_storage_object_id = NULL
    WHERE id = ANY(${erasedIds}::uuid[])`)
  await query(sql`/* deleteDeliveryReplayErasedStorage */
    DELETE FROM copyright_notice_storage_objects WHERE id = ANY(${erasedIds}::uuid[])`)

  await query(sql`/* seedDeliveryReplayWorkItems */
    INSERT INTO copyright_notice_delivery_work_items (
      id, copyright_notice_email_intake_id, recipient_role, delivery_kind, channel,
      idempotency_key, delivery_attempted_at, sent_at, body_ciphertext
    )
    SELECT id, id, 'correspondent', 'email_intake_rejected', 'email',
      'explain-replay-' || id::text,
      CASE WHEN is_pending THEN NULL ELSE received_at END,
      CASE WHEN is_pending THEN NULL ELSE received_at END,
      'v1:explain'
    FROM unnest(
      ${intakeIds}::uuid[],
      ${intakeDates}::timestamptz[],
      ${intakeIds.map((_, i) => pendingSet.has(i))}::boolean[]
    ) AS d(id, received_at, is_pending)`)

  await query(sql`/* seedDeliveryReplayReceiptHolds */
    INSERT INTO copyright_email_receipt_preservation_holds (
      copyright_notice_email_intake_id, kind, placed_by_id
    )
    SELECT id, 'court_request', ${seedUser.id}
    FROM unnest(${[...heldSet].map(i => oldIds[i]!)}::uuid[]) AS h(id)`)

  const recentIds = Array.from({ length: recentCount }, (_, i) =>
    seedUuidAtTimestamp(RECENT_EPOCH + i * STEP_MS, 400_000 + i),
  )
  const allEventIds = [...oldIds, ...recentIds]
  const allDeliveryIds = [...oldIds, ...recentIds.map(() => recentSharedId)]
  const inserted = await query(sql`/* seedDeliveryReplayLifecycleCorpus */
    INSERT INTO copyright_notice_lifecycle_changes (
      id, change_type, changed_by_id, copyright_notice_delivery_work_item_id
    )
    SELECT event_id, 'delivery_intent_replayed', ${seedUser.id}, delivery_id
    FROM unnest(${allEventIds}::uuid[], ${allDeliveryIds}::uuid[]) AS e(event_id, delivery_id)`)
  assert.equal(inserted.rowCount, allEventIds.length)

  await query(
    '/* analyzeDeliveryReplayRetention */ ANALYZE copyright_notice_lifecycle_changes, copyright_notice_delivery_work_items, copyright_notice_email_intakes, copyright_email_receipt_preservation_holds',
  )
  await query.commit()

  const restoreDeleted = async () => {
    await using tx = await beginTransaction()
    await tx(sql`/* restoreDeliveryReplayExplainRows */
      INSERT INTO copyright_notice_lifecycle_changes (
        id, change_type, changed_by_id, copyright_notice_delivery_work_item_id
      )
      SELECT event_id, 'delivery_intent_replayed', ${seedUser.id}, delivery_id
      FROM unnest(${oldIds}::uuid[], ${oldIds}::uuid[]) AS e(event_id, delivery_id)
      ON CONFLICT (id) DO NOTHING`)
    await tx('/* analyzeRestoredDeliveryReplayRows */ ANALYZE copyright_notice_lifecycle_changes')
    await tx.commit()
  }

  return { oldCount, recentCount, protectedFirstPage, protectedSecondPage, restoreDeleted }
}
