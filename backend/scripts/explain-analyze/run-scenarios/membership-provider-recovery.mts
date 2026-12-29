import { membershipWorkConfig } from '@services/memberships/work-limits'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import { setTestMicrosoftStoreRecoveryCursor } from '@voucha/test-helpers/microsoft-store-memberships'
import { write } from '@data-stores/psql'
import {
  seedActiveProviderSourceRows,
  seedProviderRecoveryNotifications,
  seedMembershipVerificationRecovery,
  seedMicrosoftRecoveryCredentials,
  seedGoogleAcknowledgmentRecovery,
} from '../seed-data/membership-provider-notifications.mts'
import { runAppleNotificationRecoveryScenarios } from './membership-apple-recovery.mts'
import { findRecoverableGooglePlayNotificationJobs } from '@services/memberships/google/notification-recovery'
import { findRecoverableGooglePlayActiveSourceJobs } from '@services/memberships/google/active-source-recovery'
import { findDueGooglePlayAcknowledgementIds } from '@services/memberships/google/acknowledgement-recovery'
import { findRecoverableMicrosoftStoreSourceJobs } from '@services/memberships/microsoft/source-recovery'
import {
  findMembershipVerificationRecoveryUpperBound,
  findRecoverableMembershipVerificationIds,
} from '@services/memberships/verification-recovery'
import { registerScenarioContract } from '../plan-expectations.mts'
import { runAndCapture } from '../run-support.mts'

export async function runMembershipProviderRecoveryScenarios(): Promise<void> {
  const { googleId } = await seedProviderRecoveryNotifications()

  await runAppleNotificationRecoveryScenarios()
  registerScenarioContract('membership-google-notification-recovery', {
    expectations: [
      {
        kind: 'usesIndexes',
        indexes: ['idx_membership_provider_evidence_records__pending_id'],
        queryContains: 'findGooglePlayNotificationSweepUpperBound',
      },
      { kind: 'maxProcessedRows', relation: 'membership_provider_evidence_records', max: 5_000 },
    ],
    seededRows: {
      membership_provider_evidence_records: 27_500,
      membership_provider_lineages: 3_500,
      membership_provider_contexts: 1_000,
    },
  })
  await runAndCapture(
    'membership-google-notification-recovery',
    findRecoverableGooglePlayNotificationJobs,
    undefined,
    ['findGooglePlayNotificationSweepUpperBound', 'findRecoverableGooglePlayNotificationJobs'],
  )
  await seedMembershipVerificationRecovery(googleId)
  registerScenarioContract('membership-verification-recovery-upper', {
    expectations: [
      { kind: 'noSeqScan', relation: 'membership_verifications' },
      { kind: 'maxProcessedRows', relation: 'membership_verifications', max: 1 },
    ],
    seededRows: { membership_verifications: 100 },
  })
  await runAndCapture(
    'membership-verification-recovery-upper',
    findMembershipVerificationRecoveryUpperBound,
    undefined,
    'findMembershipVerificationRecoveryUpperBound',
  )
  registerScenarioContract('membership-verification-recovery-page', {
    expectations: [{ kind: 'maxProcessedRows', relation: 'membership_verifications', max: 100 }],
    seededRows: { membership_verifications: 100 },
  })
  await runAndCapture(
    'membership-verification-recovery-page',
    () =>
      findRecoverableMembershipVerificationIds({
        through: '019e0000-ac00-7000-8000-999999999999',
        limit: 25,
      }),
    undefined,
    'findRecoverableMembershipVerificationIds',
  )

  const { rows: products } = await write<{ id: string }>(
    `/* seedExplainProviderRecovery:product */ SELECT id FROM membership_products ORDER BY id LIMIT 1`,
  )
  const productId = products[0]?.id
  if (!productId) throw new Error('Provider recovery EXPLAIN needs a seeded membership product')
  await seedActiveProviderSourceRows(googleId, productId, 'b2', 'b4', 12_000)
  await write(
    `/* seedExplainProviderRecovery:googleTokens */
     INSERT INTO membership_google_play_purchase_tokens
       (id, membership_provider_context_id, purchase_token_lookup_sha256,
        encrypted_purchase_token, membership_provider_lineage_id, fetched_at)
     SELECT format('019e0000-b600-7000-8000-%s', lpad(n::text, 12, '0'))::uuid,
       $1::uuid, encode(sha256(('explain-google-token-' || n)::bytea), 'hex'),
       '\\x01'::bytea,
       format('019e0000-b200-7000-8000-%s', lpad(n::text, 12, '0'))::uuid,
       NOW()
     FROM generate_series(0, 99) AS n ON CONFLICT DO NOTHING`,
    [googleId],
  )
  await write(`/* seedExplainProviderRecovery:sourceStats */ ANALYZE membership_sources`)
  await write(`/* seedExplainProviderRecovery:contextStats */
    ANALYZE membership_provider_contexts, membership_provider_lineages`)
  await write(`/* seedExplainProviderRecovery:stateStats */ ANALYZE membership_source_states`)
  await write(
    `/* seedExplainProviderRecovery:tokenStats */ ANALYZE membership_google_play_purchase_tokens`,
  )
  await seedGoogleAcknowledgmentRecovery(googleId)
  registerScenarioContract('membership-google-active-source-recovery', {
    expectations: [
      { kind: 'maxProcessedRows', relation: 'membership_sources', max: 3_000 },
      { kind: 'maxProcessedRows', relation: 'membership_google_play_purchase_tokens', max: 20_100 },
    ],
    seededRows: {
      membership_sources: 3_500,
      membership_source_states: 3_500,
      membership_provider_lineages: 3_500,
      membership_provider_contexts: 1_000,
      membership_google_play_purchase_tokens: 100,
    },
  })
  await runAndCapture(
    'membership-google-active-source-recovery',
    findRecoverableGooglePlayActiveSourceJobs,
    undefined,
    [
      'findGooglePlayActiveSourceSweepUpperBound',
      'findGooglePlayActiveSourceRecoveryBatch.sources',
    ],
  )
  await seedMicrosoftRecoveryCredentials(productId)
  await write(
    `/* seedExplainProviderRecovery:credentialStats */ ANALYZE membership_microsoft_store_credentials, membership_sources, membership_source_states, membership_provider_lineages`,
  )
  await captureMicrosoftRecovery()
  registerScenarioContract('membership-google-acknowledgement-recovery', {
    expectations: [
      {
        kind: 'maxProcessedRows',
        relation: 'membership_google_play_acknowledgment_work_items',
        max: 100,
      },
    ],
    seededRows: { membership_google_play_acknowledgment_work_items: 100 },
  })
  await runAndCapture(
    'membership-google-acknowledgement-recovery',
    findDueGooglePlayAcknowledgementIds,
    undefined,
    ['findGooglePlayAcknowledgementSweepUpperBound', 'findDueGooglePlayAcknowledgementIds'],
  )
}

async function captureMicrosoftRecovery() {
  const restore = overrideDynamicConfigFieldsForTest(membershipWorkConfig, {
    source_recovery_batch_size: 10,
  })
  const reset = { cursor: null, upperBound: null }
  try {
    for (const later of [false, true]) {
      const label = later
        ? 'membership-microsoft-source-recovery-later'
        : 'membership-microsoft-source-recovery'
      await setTestMicrosoftStoreRecoveryCursor(
        later
          ? {
              cursor: '019e0000-b500-7000-8000-000000004069',
              upperBound: '019e0000-b500-7000-8000-000000004999',
            }
          : reset,
      )
      registerScenarioContract(label, {
        expectations: [
          { kind: 'usesIndexes', indexes: ['idx_membership_sources__microsoft_recovery'] },
          { kind: 'maxProcessedRows', relation: 'membership_sources', max: 10 },
          {
            kind: 'maxProcessedRows',
            relation: 'membership_sources',
            max: later ? 10 : 1,
            captureIndex: 0,
          },
          // EXPLAIN rounds each loop's filtered rows before multiplying by the loop count.
          { kind: 'maxProcessedRows', relation: 'membership_microsoft_store_credentials', max: 20 },
        ],
        seededRows: {
          membership_sources: 8_500,
          membership_source_states: 8_500,
          membership_provider_lineages: 8_500,
          membership_provider_contexts: 1_000,
          membership_microsoft_store_credentials: 5_000,
        },
      })
      await runAndCapture(label, findRecoverableMicrosoftStoreSourceJobs, undefined, [
        ...(later ? [] : ['findMicrosoftStoreSourceRecoverySweepUpperBound']),
        'findRecoverableMicrosoftStoreSourceJobs.sources',
      ])
    }
  } finally {
    restore()
    await setTestMicrosoftStoreRecoveryCursor(reset)
  }
}
