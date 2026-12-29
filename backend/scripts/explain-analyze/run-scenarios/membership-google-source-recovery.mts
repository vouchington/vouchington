import { membershipWorkConfig } from '@services/memberships/work-limits'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import { setGoogleActiveSourceCursor } from '@voucha/test-helpers/google-play-recovery'
import { write } from '@data-stores/psql'
import { findRecoverableGooglePlayActiveSourceJobs } from '@services/memberships/google/active-source-recovery'
import { seedActiveProviderSourceRows } from '../seed-data/membership-provider-notifications.mts'
import { registerScenarioContract } from '../plan-expectations.mts'
import { runAndCapture } from '../run-support.mts'

export async function seedGoogleRecovery(googleId: string, productId: string) {
  // Only the last 100 tokens have been fetched. Both measured pages yield no jobs.
  await seedActiveProviderSourceRows(googleId, productId, 'b2', 'b4', 12_000, 5_000)
  await write(
    `/* seedExplainProviderRecovery:googleTokens */
     INSERT INTO membership_google_play_purchase_tokens
       (id, membership_provider_context_id, purchase_token_lookup_sha256,
        encrypted_purchase_token, membership_provider_lineage_id, fetched_at)
     SELECT format('019e0000-b600-7000-8000-%s', lpad(n::text, 12, '0'))::uuid,
       $1::uuid, encode(sha256(('explain-google-token-' || n)::bytea), 'hex'),
       '\\x01'::bytea,
       format('019e0000-b200-7000-8000-%s', lpad(n::text, 12, '0'))::uuid,
       CASE WHEN n >= 4900 THEN NOW() END
     FROM generate_series(0, 4999) AS n ON CONFLICT DO NOTHING`,
    [googleId],
  )
  await write(`/* seedExplainProviderRecovery:sourceStats */ ANALYZE membership_sources`)
  await write(`/* seedExplainProviderRecovery:contextStats */
    ANALYZE membership_provider_contexts, membership_provider_lineages`)
  await write(`/* seedExplainProviderRecovery:stateStats */ ANALYZE membership_source_states`)
  await write(
    `/* seedExplainProviderRecovery:tokenStats */ ANALYZE membership_google_play_purchase_tokens`,
  )
}

export async function captureGoogleRecovery() {
  const restore = overrideDynamicConfigFieldsForTest(membershipWorkConfig, {
    source_recovery_batch_size: 10,
  })
  try {
    for (const later of [false, true]) {
      const label = later
        ? 'membership-google-active-source-recovery-later'
        : 'membership-google-active-source-recovery'
      await setGoogleActiveSourceCursor(
        later ? '019e0000-b400-7000-8000-000000004069' : null,
        later ? '019e0000-b400-7000-8000-000000004999' : null,
      )
      registerScenarioContract(label, {
        expectations: [
          { kind: 'usesIndexes', indexes: ['idx_membership_sources__google_play_purchases'] },
          { kind: 'maxProcessedRows', relation: 'membership_sources', max: 10 },
          {
            kind: 'maxProcessedRows',
            relation: 'membership_sources',
            max: later ? 10 : 1,
            captureIndex: 0,
          },
          { kind: 'maxProcessedRows', relation: 'membership_source_states', max: 10 },
          { kind: 'maxProcessedRows', relation: 'membership_google_play_purchase_tokens', max: 20 },
        ],
        seededRows: {
          membership_sources: 13_400,
          membership_source_states: 13_400,
          membership_google_play_purchase_tokens: 5_000,
        },
      })
      await runAndCapture(label, findRecoverableGooglePlayActiveSourceJobs, undefined, [
        ...(later ? [] : ['findGooglePlayActiveSourceSweepUpperBound']),
        'findGooglePlayActiveSourceRecoveryBatch.sources',
      ])
    }
  } finally {
    restore()
    await setGoogleActiveSourceCursor(null, null)
  }
}
