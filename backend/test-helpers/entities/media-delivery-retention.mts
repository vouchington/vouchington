import { randomUUID } from 'node:crypto'
import { onTestFinished } from 'vitest'
import { read, write, type TransactionQuery } from '@data-stores/psql'
import { v7 } from 'uuid'
import { withCommittedPostgresTransactionForTest } from '../postgres-transaction.mts'

/** Both lanes need committed checkpoints without touching the shared retention singleton. */
export async function createMediaDeliveryCursorForTest() {
  const schema = `delivery_cursor_${randomUUID().replaceAll('-', '')}`
  // no-mistakes-disable-next-line postgres-no-test-state-mutation -- Only the two racing connections use this unique namespace.
  await write(`/* createDeliveryCursorSchema */ CREATE SCHEMA ${schema}`)
  onTestFinished(async () => {
    // no-mistakes-disable-next-line postgres-no-test-state-mutation -- Drop only this test's cursor and namespace.
    await write(`/* dropDeliveryCursorSchema */ DROP SCHEMA ${schema} CASCADE`)
  })
  function run<Result>(operation: (query: TransactionQuery) => Promise<Result>) {
    return withCommittedPostgresTransactionForTest(async query => {
      await query(
        `/* scopeDeliveryCursor */ SET LOCAL search_path TO ${schema}, pg_catalog, public`,
      )
      return operation(query)
    })
  }
  await run(async query => {
    // no-mistakes-disable-next-line postgres-no-test-state-mutation -- A session-local temporary table cannot be shared across independent transactions.
    await query(`/* createPrivateDeliveryCursor */ CREATE TABLE ${schema}.media_delivery_change_retention_cursors
      (LIKE public.media_delivery_change_retention_cursors INCLUDING ALL)`)
    await resetMediaDeliveryRetentionCursorForTest(query)
  })
  return run
}

export async function insertAgedMediaDeliveryTransitionForTest(
  recordId: string,
  generation: string,
  desiredState: 'allow' | 'withheld',
  ageDate: Date,
  completedAt = ageDate,
  query?: TransactionQuery,
): Promise<string> {
  const id = v7({ msecs: ageDate.getTime() })
  await (query ?? write)(
    `/* insertAgedMediaDeliveryTransitionForTest */
    INSERT INTO media_delivery_registry_changes
      (id, media_delivery_registry_record_id, generation, change_type, desired_state, completed_at)
    VALUES ($1, $2, $3, 'completed', $4, $5)`,
    [id, recordId, generation, desiredState, completedAt],
  )
  return id
}

export async function updateMediaDeliveryTransitionForTest(id: string): Promise<void> {
  await write(
    `/* updateMediaDeliveryTransitionForTest */
    UPDATE media_delivery_registry_changes SET delivery_attempt_count = 1 WHERE id = $1`,
    [id],
  )
}

export async function insertAgedFailedMediaDeliveryTransitionForTest(
  recordId: string,
  generation: string,
  failedAt: Date,
): Promise<string> {
  const id = v7({ msecs: failedAt.getTime() })
  await write(
    `/* insertAgedFailedMediaDeliveryTransitionForTest */
    INSERT INTO media_delivery_registry_changes
      (id, media_delivery_registry_record_id, generation, change_type,
        delivery_attempt_count, completed_at, failure_message)
    VALUES ($1, $2, $3, 'failed', 5, $4, 'test provider outage')`,
    [id, recordId, generation, failedAt],
  )
  return id
}

export async function setMediaDeliveryDesiredStateForTest(
  recordId: string,
  desiredState: 'allow' | 'withheld',
  query?: TransactionQuery,
): Promise<string> {
  const { rows } = await (query ?? write)<{ generation: string }>(
    `/* setMediaDeliveryDesiredStateForTest */
    UPDATE media_delivery_registry_records SET desired_state = $2 WHERE id = $1
    RETURNING generation::text`,
    [recordId, desiredState],
  )
  if (!rows[0]) throw new Error('Missing owned media delivery record')
  return rows[0].generation
}

export async function deleteMediaDeliveryTransitionForTest(id: string): Promise<void> {
  await write(
    `/* deleteMediaDeliveryTransitionForTest */
    DELETE FROM media_delivery_registry_changes WHERE id = $1`,
    [id],
  )
}

export async function mediaDeliveryTransitionExistsForTest(
  id: string,
  query?: TransactionQuery,
): Promise<boolean> {
  const { rows } = await (query ?? read)(
    `/* mediaDeliveryTransitionExistsForTest */
    SELECT 1 FROM media_delivery_registry_changes WHERE id = $1`,
    [id],
  )
  return rows.length > 0
}

export async function resetMediaDeliveryRetentionCursorForTest(
  query: TransactionQuery,
): Promise<void> {
  await query(`/* ensureMediaDeliveryRetentionCursorForTest */
    INSERT INTO media_delivery_change_retention_cursors (is_singleton)
    VALUES (TRUE) ON CONFLICT DO NOTHING`)
  await query(`/* resetMediaDeliveryRetentionCursorForTest */
    UPDATE media_delivery_change_retention_cursors
    SET cursor_change_id = NULL, sweep_upper_bound_change_id = NULL WHERE is_singleton`)
}
