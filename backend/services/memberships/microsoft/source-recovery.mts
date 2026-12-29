import { findSourcesAfterCursor, findSourceSweepUpperBound } from './source-recovery-page.mts'
import { renewSourceKeys } from './renew-source-keys.mts'
import { isMicrosoftStoreApiConfigured } from './configured-client.mts'
import { getMembershipWorkLimit } from '@services/memberships/work-limits'
import { createHash } from 'node:crypto'
import { beginTransaction, type QueryExecutor, write } from '@data-stores/psql'
import { enqueueProcessMembershipVerification } from '@queues/memberships/enqueues'
import sql from 'sql-template-strings'
import {
  createMembershipVerificationInTransaction,
  createMembershipVerificationFingerprint,
} from '../verifications.mts'
import {
  getSourceContext,
  recoveryEvidence,
  type MicrosoftStoreSourceRecoveryContext,
} from './source-recovery-context.mts'

const SWEEP_BUCKET_MS = 60 * 60 * 1000
type MicrosoftStoreSourceRecoveryBatch = {
  sourceIds: string[]
  previousCursor: string | null
  previousUpperBound: string | null
  sweepUpperBound: string | null
  nextCursor: string | null
  completesSweep: boolean
}

export async function findRecoverableMicrosoftStoreSourceJobs(
  query: QueryExecutor = write,
): Promise<MicrosoftStoreSourceRecoveryBatch> {
  const RECOVERY_BATCH_SIZE = getMembershipWorkLimit('source_recovery_batch_size')
  const cursor = await findRecoveryCursor(query)
  const sweepUpperBound = cursor.previousUpperBound ?? (await findSourceSweepUpperBound(query))
  const page = sweepUpperBound
    ? await findSourcesAfterCursor(
        query,
        cursor.previousCursor,
        sweepUpperBound,
        RECOVERY_BATCH_SIZE,
      )
    : []
  const nextCursor = page.at(-1)?.id ?? null
  return {
    ...cursor,
    sourceIds: page.flatMap(row => (row.eligible ? [row.id] : [])),
    sweepUpperBound,
    nextCursor,
    completesSweep: page.length < RECOVERY_BATCH_SIZE || nextCursor === sweepUpperBound,
  }
}
export async function advanceMicrosoftStoreSourceRecoveryCursor(
  batch: MicrosoftStoreSourceRecoveryBatch,
  query: QueryExecutor = write,
): Promise<boolean> {
  if (!batch.sweepUpperBound) return false
  const lastSourceId = batch.completesSweep ? null : batch.nextCursor
  const upperBound = batch.completesSweep ? null : batch.sweepUpperBound
  const { rowCount } = await query(
    sql`/* advanceMicrosoftStoreSourceRecoveryCursor */ INSERT INTO membership_microsoft_store_recovery_cursors (is_singleton, cursor_source_id, sweep_upper_bound_source_id) VALUES (TRUE, ${lastSourceId}::UUID, ${upperBound}::UUID) ON CONFLICT (is_singleton) DO UPDATE SET cursor_source_id = EXCLUDED.cursor_source_id, sweep_upper_bound_source_id = EXCLUDED.sweep_upper_bound_source_id WHERE membership_microsoft_store_recovery_cursors.cursor_source_id IS NOT DISTINCT FROM ${batch.previousCursor}::UUID AND membership_microsoft_store_recovery_cursors.sweep_upper_bound_source_id IS NOT DISTINCT FROM ${batch.previousUpperBound}::UUID`,
  )
  return rowCount === 1
}
export async function renewAndReconcileMicrosoftStoreSource(options: {
  sourceId: string
}): Promise<void> {
  if (!isMicrosoftStoreApiConfigured()) return
  // Read payment credentials on the primary before calling Microsoft, outside any transaction.
  const context = await getSourceContext(options.sourceId, write)
  if (!context) return
  try {
    await renewSourceKeys(context)
  } finally {
    // Even a transient renewal failure must not hide refunds while the old keys still work.
    await reconcileMicrosoftStoreSource(options)
  }
}

export async function reconcileMicrosoftStoreSource({
  sourceId,
}: {
  sourceId: string
}): Promise<void> {
  const verification = await findOrCreateRecoveryVerification(sourceId)
  if (verification?.status === 'pending')
    await enqueueProcessMembershipVerification({ verificationId: verification.id })
}
async function findOrCreateRecoveryVerification(
  sourceId: string,
): Promise<{ id: string; status: 'pending' | 'verified' | 'conflict' | 'rejected' } | null> {
  await using query = await beginTransaction()
  const context = await getSourceContext(sourceId, query)
  if (!context) return null
  const evidence = recoveryEvidence(context)
  const requestFingerprint = createMembershipVerificationFingerprint(
    'microsoft_store',
    null,
    evidence,
  )
  const existingVerificationId = await findPendingRecoveryVerification(
    context,
    requestFingerprint,
    query,
  )
  if (existingVerificationId) {
    await query.commit()
    return { id: existingVerificationId, status: 'pending' }
  }
  const verification = await createMembershipVerificationInTransaction(
    {
      userId: context.userId,
      provider: 'microsoft_store',
      purchaseIntentId: null,
      isServerInitiated: true,
      idempotencyKey: recoveryIdempotencyKey(
        context.sourceId,
        context.collectionsKeyLookupSha256,
        context.purchaseKeyLookupSha256,
      ),
      trustedProviderContext: {
        environment: context.environment,
        applicationId: context.applicationId,
      },
      evidence,
    },
    query,
  )
  await query.commit()
  return { id: verification.id, status: verification.status }
}
async function findRecoveryCursor(query: QueryExecutor): Promise<{
  previousCursor: string | null
  previousUpperBound: string | null
}> {
  await query(sql`/* ensureMicrosoftStoreRecoveryCursor */
    INSERT INTO membership_microsoft_store_recovery_cursors (is_singleton)
    VALUES (TRUE) ON CONFLICT DO NOTHING`)
  const { rows } = await query<{
    cursor_source_id: string | null
    sweep_upper_bound_source_id: string | null
  }>(
    sql`/* findMicrosoftStoreSourceRecoveryCursor */ SELECT cursor_source_id, sweep_upper_bound_source_id FROM membership_microsoft_store_recovery_cursors WHERE is_singleton`,
  )
  return {
    previousCursor: rows[0]?.cursor_source_id ?? null,
    previousUpperBound: rows[0]?.sweep_upper_bound_source_id ?? null,
  }
}
async function findPendingRecoveryVerification(
  context: MicrosoftStoreSourceRecoveryContext,
  requestFingerprint: string,
  query: QueryExecutor,
): Promise<string | null> {
  const { rows } = await query<{ id: string }>(
    sql`/* findPendingMicrosoftStoreSourceRecoveryVerification */ SELECT id
      FROM membership_verifications
      WHERE user_id = ${context.userId}
        AND membership_provider_context_id = ${context.providerContextId}::UUID
        AND request_fingerprint = ${requestFingerprint} AND verified_at IS NULL
        AND conflicted_at IS NULL AND rejected_at IS NULL
      LIMIT 1`,
  )
  return rows[0]?.id ?? null
}
function recoveryIdempotencyKey(
  sourceId: string,
  collectionsDigest: string,
  purchaseDigest: string,
): string {
  const digest = createHash('sha256')
    .update(
      `microsoft-store-source:${sourceId}:${collectionsDigest}:${purchaseDigest}:${Math.floor(Date.now() / SWEEP_BUCKET_MS)}`,
    )
    .digest('hex')
  return `${digest.slice(0, 8)}-${digest.slice(8, 12)}-4${digest.slice(13, 16)}-8${digest.slice(17, 20)}-${digest.slice(20, 32)}`
}
