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
  recoveryWindow,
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

export async function findRecoverableMicrosoftStoreSourceJobs(): Promise<MicrosoftStoreSourceRecoveryBatch> {
  const RECOVERY_BATCH_SIZE = getMembershipWorkLimit('source_recovery_batch_size')
  const cursor = await findRecoveryCursor()
  const sweepUpperBound = cursor.previousUpperBound ?? (await findSourceSweepUpperBound())
  const sourceIds = await findSourcesAfterCursor(
    cursor.previousCursor,
    sweepUpperBound,
    RECOVERY_BATCH_SIZE,
  )
  const page = sourceIds.slice(0, RECOVERY_BATCH_SIZE)
  return {
    ...cursor,
    sourceIds: page,
    sweepUpperBound,
    nextCursor: page.at(-1) ?? null,
    completesSweep: sourceIds.length <= RECOVERY_BATCH_SIZE,
  }
}
export async function advanceMicrosoftStoreSourceRecoveryCursor(
  batch: MicrosoftStoreSourceRecoveryBatch,
): Promise<boolean> {
  if (!batch.sweepUpperBound) return false
  const lastSourceId = batch.completesSweep ? null : batch.nextCursor
  const upperBound = batch.completesSweep ? null : batch.sweepUpperBound
  const { rowCount } = await write(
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
async function findRecoveryCursor(): Promise<{
  previousCursor: string | null
  previousUpperBound: string | null
}> {
  await write(sql`/* ensureMicrosoftStoreRecoveryCursor */
    INSERT INTO membership_microsoft_store_recovery_cursors (is_singleton)
    VALUES (TRUE) ON CONFLICT DO NOTHING`)
  const { rows } = await write<{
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
async function findSourcesAfterCursor(
  cursor: string | null,
  upperBound: string | null,

  RECOVERY_BATCH_SIZE: number,
): Promise<string[]> {
  const { rows } = await write<{ sourceId: string }>(
    sql`/* findRecoverableMicrosoftStoreSourceJobs.sources */ SELECT source.id AS "sourceId" FROM membership_sources source INNER JOIN membership_source_states state ON state.membership_source_id = source.id INNER JOIN membership_provider_lineages lineage ON lineage.id = source.membership_provider_lineage_id INNER JOIN membership_provider_contexts context ON context.id = lineage.membership_provider_context_id INNER JOIN membership_microsoft_store_credentials credential ON credential.user_id = source.user_id AND credential.membership_provider_context_id = lineage.membership_provider_context_id WHERE source.source_kind = 'direct' AND source.user_id IS NOT NULL AND context.provider = 'microsoft_store' AND credential.rejected_key_lookup_sha256 IS DISTINCT FROM credential.collections_key_lookup_sha256 AND credential.rejected_key_lookup_sha256 IS DISTINCT FROM credential.purchase_key_lookup_sha256 AND credential.collections_expires_at > CURRENT_TIMESTAMP AND credential.purchase_expires_at > CURRENT_TIMESTAMP`
      .append(recoveryWindow())
      .append(
        sql` AND (${cursor}::UUID IS NULL OR source.id > ${cursor}::UUID) AND (${upperBound}::UUID IS NULL OR source.id <= ${upperBound}::UUID) ORDER BY source.id LIMIT ${RECOVERY_BATCH_SIZE + 1}`,
      ),
  )
  return rows.map(row => row.sourceId)
}
async function findSourceSweepUpperBound(): Promise<string | null> {
  const { rows } = await write<{ sourceId: string }>(
    sql`/* findMicrosoftStoreSourceRecoverySweepUpperBound */ SELECT source.id AS "sourceId" FROM membership_sources source INNER JOIN membership_source_states state ON state.membership_source_id = source.id INNER JOIN membership_provider_lineages lineage ON lineage.id = source.membership_provider_lineage_id INNER JOIN membership_provider_contexts context ON context.id = lineage.membership_provider_context_id INNER JOIN membership_microsoft_store_credentials credential ON credential.user_id = source.user_id AND credential.membership_provider_context_id = lineage.membership_provider_context_id WHERE source.source_kind = 'direct' AND source.user_id IS NOT NULL AND context.provider = 'microsoft_store' AND credential.rejected_key_lookup_sha256 IS DISTINCT FROM credential.collections_key_lookup_sha256 AND credential.rejected_key_lookup_sha256 IS DISTINCT FROM credential.purchase_key_lookup_sha256 AND credential.collections_expires_at > CURRENT_TIMESTAMP AND credential.purchase_expires_at > CURRENT_TIMESTAMP`
      .append(recoveryWindow())
      .append(sql` ORDER BY source.id DESC LIMIT 1`),
  )
  return rows[0]?.sourceId ?? null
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
