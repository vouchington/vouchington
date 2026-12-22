import { runCleanupPage } from '@data-stores/psql/cleanup-page'
import { beginTransaction, type TransactionQuery } from '@data-stores/psql'
import { createCodedError } from '@vouchington/sentry'
import { IDEMPOTENCY_KEY_REUSED } from '@modules/on-error/error-codes'
import { hashAdmissionIntent } from '@services/contribution-gating/admission'
import sql from 'sql-template-strings'
import assert from 'http-assert'
import type { ImportTopicResult } from './import-topics-types.mts'
import {
  getTopicImportLimit,
  getUserImportExportConfig,
  USER_IMPORT_EXPORT_MAX_VALUES,
} from './config.mts'

const TOPIC_IMPORT_REPLAY_RETENTION_HOURS = 48

export const selectTopicImportAttempt = `/* claimTopicImportAttempt.get */
  SELECT id, intent_sha256, response,
    retention_expires_at <= clock_timestamp() AS expired
  FROM user_topic_import_attempts
  WHERE user_id = $1 AND idempotency_key = $2
    AND ($3::boolean OR retention_expires_at > clock_timestamp())
  -- lock-reason: prevents: replacing an attempt while another claimant extends its replay or a finalizer publishes its response; writer: topic import claim and completion.
  FOR UPDATE`

type TopicImportAttemptRow = {
  id: string
  intent_sha256: string
  response: ImportTopicResult[] | null
  expired: boolean
}

export type TopicImportAttempt = Readonly<{
  id: string
  response?: ImportTopicResult[]
}>

/** Binds an actor-owned request key to one ordered topic-import batch. */
export async function claimTopicImportAttempt(
  userId: string,
  idempotencyKey: string,
  names: readonly string[],
  newAdmissionRejection?: string,
): Promise<TopicImportAttempt> {
  const hardMax = USER_IMPORT_EXPORT_MAX_VALUES.topic_import_max_items
  assert(names.length <= hardMax, 400, `At most ${hardMax} topics`)
  const limit = getTopicImportLimit()
  const admissionRejection =
    newAdmissionRejection ?? (names.length > limit ? `At most ${limit} topics` : undefined)
  const intentSha256 = topicImportIntentSha256(names)
  await using query = await beginTransaction()
  const result = await claimTopicImportAttemptInTransaction(
    query,
    userId,
    idempotencyKey,
    intentSha256,
    admissionRejection,
  )
  await query.commit()
  return result
}

async function claimTopicImportAttemptInTransaction(
  query: TransactionQuery,
  userId: string,
  idempotencyKey: string,
  intentSha256: string,
  admissionRejection: string | undefined,
): Promise<TopicImportAttempt> {
  const canAdmit = admissionRejection === undefined
  if (canAdmit) {
    await query(sql`/* claimTopicImportAttempt.insert */
        INSERT INTO user_topic_import_attempts (
          user_id, idempotency_key, intent_sha256, retention_expires_at
        ) VALUES (
          ${userId}, ${idempotencyKey}, ${intentSha256},
          NOW() + ${TOPIC_IMPORT_REPLAY_RETENTION_HOURS} * INTERVAL '1 hour'
        )
        ON CONFLICT (user_id, idempotency_key) DO NOTHING`)
  }
  const result = await query<TopicImportAttemptRow>(selectTopicImportAttempt, [
    userId,
    idempotencyKey,
    canAdmit,
  ])
  const row = result.rows[0]
  if (!canAdmit) assert(row && !row.expired, 400, admissionRejection)
  if (!row) throw new Error('Topic import attempt was not returned')
  if (row.expired) {
    await query(sql`/* claimTopicImportAttempt.deleteExpired */
        DELETE FROM user_topic_import_attempts WHERE id = ${row.id}`)
    const replacement = await query<{ id: string }>(sql`/* claimTopicImportAttempt.replace */
        INSERT INTO user_topic_import_attempts (
          user_id, idempotency_key, intent_sha256, retention_expires_at
        ) VALUES (
          ${userId}, ${idempotencyKey}, ${intentSha256},
          NOW() + ${TOPIC_IMPORT_REPLAY_RETENTION_HOURS} * INTERVAL '1 hour'
        )
        RETURNING id`)
    const replacementId = replacement.rows[0]?.id
    if (!replacementId) throw new Error('Replacement topic import attempt was not returned')
    return { id: replacementId }
  }
  if (row.intent_sha256 !== intentSha256) {
    throw createCodedError(
      409,
      'This Idempotency-Key was already used for a different request.',
      IDEMPOTENCY_KEY_REUSED,
    )
  }
  if (row.response === null) return { id: row.id }
  await query(sql`/* claimTopicImportAttempt.extendReplay */
      UPDATE user_topic_import_attempts
      SET retention_expires_at = clock_timestamp()
        + ${TOPIC_IMPORT_REPLAY_RETENTION_HOURS} * INTERVAL '1 hour'
      WHERE id = ${row.id}`)
  return { id: row.id, response: row.response }
}

/** Opens the writer transaction that serializes and publishes one exact import response. */
export async function finalizeTopicImportAttempt(
  attemptId: string,
  buildResponse: (query: TransactionQuery) => Promise<ImportTopicResult[]>,
): Promise<ImportTopicResult[]> {
  await using query = await beginTransaction()
  const result = await completeTopicImportAttempt(query, attemptId, () => buildResponse(query))
  await query.commit()
  return result
}

async function completeTopicImportAttempt(
  query: TransactionQuery,
  attemptId: string,
  buildResponse: () => Promise<ImportTopicResult[]>,
): Promise<ImportTopicResult[]> {
  // lock-reason: prevents: two finalizers building different responses for one import; writer: concurrent topic import completion.
  const locked = await query<{
    response: ImportTopicResult[] | null
  }>(sql`/* completeTopicImportAttempt.lock */
    SELECT response
    FROM user_topic_import_attempts
    WHERE id = ${attemptId}
    FOR UPDATE`)
  const storedResponse = locked.rows[0]?.response
  if (storedResponse !== null && storedResponse !== undefined) return storedResponse
  if (locked.rowCount !== 1) throw new Error('Topic import attempt was not found during completion')

  const response = await buildResponse()
  const completed = await query<{
    response: ImportTopicResult[]
  }>(sql`/* completeTopicImportAttempt.complete */
    UPDATE user_topic_import_attempts
    SET response = ${JSON.stringify(response)}::jsonb,
      completed_at = clock_timestamp(),
      retention_expires_at = clock_timestamp()
        + ${TOPIC_IMPORT_REPLAY_RETENTION_HOURS} * INTERVAL '1 hour'
    WHERE id = ${attemptId}
    RETURNING response`)
  const completedResponse = completed.rows[0]?.response
  if (!completedResponse) throw new Error('Completed topic import response was not returned')
  return completedResponse
}

function topicImportIntentSha256(names: readonly string[]): string {
  return hashAdmissionIntent({ route: 'my.import.topics', names })
}

/** Deletes one bounded page of completed replays or abandoned pending attempts. */
export async function pruneExpiredTopicImportAttempts(
  now?: Date,
  batchSize = getUserImportExportConfig().topic_import_attempt_prune_batch_size,
  lowerBoundDate?: Date,
  options?: { query?: TransactionQuery },
): Promise<number> {
  if (!Number.isInteger(batchSize) || batchSize < 1) throw new Error('batchSize must be positive')
  const statement = sql`/* pruneExpiredTopicImportAttempts */
      WITH expired AS (
        SELECT attempt.id
        FROM user_topic_import_attempts attempt
        WHERE attempt.retention_expires_at <= COALESCE(${now ?? null}::timestamptz, NOW())
          AND (${lowerBoundDate ?? null}::timestamptz IS NULL
            OR attempt.retention_expires_at >= ${lowerBoundDate ?? null}::timestamptz)
        ORDER BY attempt.retention_expires_at, attempt.id
        LIMIT ${batchSize}
      )
      DELETE FROM user_topic_import_attempts
      WHERE id = ANY(ARRAY(SELECT id FROM expired))
        AND retention_expires_at <= COALESCE(${now ?? null}::timestamptz, NOW())
        AND (${lowerBoundDate ?? null}::timestamptz IS NULL
          OR retention_expires_at >= ${lowerBoundDate ?? null}::timestamptz)
      RETURNING id`
  const result = await runCleanupPage(query => query(statement), options?.query)
  return result?.rowCount ?? 0
}
