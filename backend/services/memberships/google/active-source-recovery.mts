import { getMembershipWorkLimit } from '@services/memberships/work-limits'
import { createHash } from 'node:crypto'
import { write, type QueryExecutor } from '@data-stores/psql'
import { decryptSecret } from '@modules/token-secrets'
import { createMembershipVerification } from '../verifications.mts'
import { advanceGooglePlayRecoverySweep, beginGooglePlayRecoverySweep } from './recovery-cursor.mts'
import sql from 'sql-template-strings'

const NIL_UUID = '00000000-0000-0000-0000-000000000000'
const RECOVERY_CURSOR_ID = 'active_sources'
const SWEEP_BUCKET_MS = 60 * 60 * 1000

export type GooglePlayActiveSourceRecoveryBatch = {
  sourceIds: string[]
  previousCursor: string | null
  previousUpperBound: string | null
  sweepUpperBound: string | null
  nextCursor: string | null
  completesSweep: boolean
}

/** Finds bounded, currently active or recently stale direct Google sources. */
export async function findRecoverableGooglePlayActiveSourceJobs(
  query: QueryExecutor = write,
): Promise<GooglePlayActiveSourceRecoveryBatch> {
  const RECOVERY_BATCH_SIZE = getMembershipWorkLimit('source_recovery_batch_size')
  const cursor = await beginGooglePlayRecoverySweep({
    cursorId: RECOVERY_CURSOR_ID,
    query,
    findUpperBound: () => findActiveSourceSweepUpperBound(query),
  })
  const page = cursor.sweepUpperBound
    ? await findSourcesAfterCursor(
        query,
        cursor.previousCursor,
        cursor.sweepUpperBound,
        RECOVERY_BATCH_SIZE,
      )
    : []
  const nextCursor = page.at(-1)?.id ?? null
  return {
    ...cursor,
    sourceIds: page.flatMap(row => (row.eligible ? [row.id] : [])),
    nextCursor,
    completesSweep: page.length < RECOVERY_BATCH_SIZE || nextCursor === cursor.sweepUpperBound,
  }
}

/** Advances only when the caller's fan-out still owns the cursor it scanned. */
export async function advanceGooglePlayActiveSourceRecoveryCursor(
  batch: GooglePlayActiveSourceRecoveryBatch,
  query: QueryExecutor = write,
): Promise<boolean> {
  return advanceGooglePlayRecoverySweep({ cursorId: RECOVERY_CURSOR_ID, ...batch, query })
}

/** Admits one source observation to the canonical verification job without exposing its token. */
export async function reconcileGooglePlayActiveSource(options: {
  sourceId: string
}): Promise<void> {
  const context = await getActiveSourceContext(options.sourceId)
  if (!context) return
  const purchaseToken = decryptSecret(
    context.encryptedPurchaseToken.toString(),
    `membership-google-play-token:${context.purchaseTokenLookupSha256}`,
  )
  const idempotencyKey = createGooglePlayActiveSourceIdempotencyKey(
    context.sourceId,
    context.purchaseTokenLookupSha256,
    Math.floor(Date.now() / SWEEP_BUCKET_MS).toString(),
  )
  await createMembershipVerification({
    userId: context.userId,
    provider: 'google_play',
    purchaseIntentId: null,
    idempotencyKey,
    isServerInitiated: true,
    trustedProviderContext: {
      environment: context.environment,
      applicationId: context.applicationId,
    },
    evidence: {
      purchase_token: purchaseToken,
      active_source_id: context.sourceId,
      active_source_reconciliation: idempotencyKey,
    },
  })
}

async function findSourcesAfterCursor(
  query: QueryExecutor,
  cursor: string | null,
  upperBound: string,
  limit: number,
) {
  // Project eligibility so the last scanned purchase advances even an empty job page.
  const { rows } = await query<{
    id: string
    eligible: boolean | null
  }>(sql`/* findGooglePlayActiveSourceRecoveryBatch.sources */
    SELECT source.id, (
      SELECT TRUE
      FROM membership_source_states state
      JOIN membership_google_play_purchase_tokens token
        ON token.membership_provider_lineage_id = source.membership_provider_lineage_id
      WHERE state.membership_source_id = source.id
        AND state.cancelled_at IS NULL
        AND state.expired_at IS NULL
        AND token.fetched_at IS NOT NULL
        AND NOT EXISTS (
          SELECT 1 FROM membership_google_play_purchase_tokens successor
          WHERE successor.linked_purchase_token_id = token.id
            AND successor.fetched_at IS NOT NULL
        )
      LIMIT 1
    ) AS eligible
    FROM membership_sources source
    WHERE source.provider = 'google_play' AND source.source_kind = 'direct' AND source.user_id IS NOT NULL
      AND source.id > ${cursor ?? NIL_UUID}::UUID AND source.id <= ${upperBound}::UUID
    ORDER BY source.id LIMIT ${limit}`)
  return rows
}

async function findActiveSourceSweepUpperBound(query: QueryExecutor): Promise<string | null> {
  const { rows } = await query<{ id: string }>(sql`/* findGooglePlayActiveSourceSweepUpperBound */
    SELECT id FROM membership_sources
    WHERE provider = 'google_play' AND source_kind = 'direct' AND user_id IS NOT NULL
    ORDER BY id DESC LIMIT 1`)
  return rows[0]?.id ?? null
}

type ActiveSourceContext = {
  sourceId: string
  userId: string
  environment: 'test' | 'production'
  applicationId: string
  encryptedPurchaseToken: Buffer
  purchaseTokenLookupSha256: string
}

async function getActiveSourceContext(sourceId: string): Promise<ActiveSourceContext | null> {
  const { rows } = await write<ActiveSourceContext>(sql`/* getGooglePlayActiveSourceContext */
    SELECT source.id AS "sourceId", source.user_id AS "userId",
      context.environment, context.application_id AS "applicationId",
      token.encrypted_purchase_token AS "encryptedPurchaseToken",
      token.purchase_token_lookup_sha256 AS "purchaseTokenLookupSha256"
    FROM membership_sources source
    INNER JOIN membership_source_states state ON state.membership_source_id = source.id
    INNER JOIN membership_provider_lineages lineage
      ON lineage.id = source.membership_provider_lineage_id
    INNER JOIN membership_provider_contexts context ON context.id = lineage.membership_provider_context_id
    INNER JOIN LATERAL (
      SELECT token.encrypted_purchase_token, token.purchase_token_lookup_sha256
      FROM membership_google_play_purchase_tokens token
      WHERE token.membership_provider_lineage_id = lineage.id
        AND token.fetched_at IS NOT NULL
        AND NOT EXISTS (
          SELECT 1 FROM membership_google_play_purchase_tokens successor
          WHERE successor.linked_purchase_token_id = token.id
            AND successor.fetched_at IS NOT NULL
        )
      ORDER BY token.id DESC
      LIMIT 1
    ) token ON true
    WHERE source.id = ${sourceId}::UUID
      AND source.source_kind = 'direct'
      AND source.user_id IS NOT NULL
      AND context.provider = 'google_play'
      AND state.cancelled_at IS NULL
      AND state.expired_at IS NULL`)
  return rows[0] ?? null
}

function createGooglePlayActiveSourceIdempotencyKey(
  sourceId: string,
  purchaseTokenLookupSha256: string,
  sweepBucket: string,
): string {
  const digest = createHash('sha256')
    .update(`google-play-active-source:${sourceId}:${purchaseTokenLookupSha256}:${sweepBucket}`)
    .digest('hex')
  return `${digest.slice(0, 8)}-${digest.slice(8, 12)}-4${digest.slice(13, 16)}-8${digest.slice(17, 20)}-${digest.slice(20, 32)}`
}
