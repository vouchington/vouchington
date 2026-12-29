import { describe, expect, it, onTestFinished } from 'vitest'
import {
  acquireModerationOperationRetentionTestLock,
  createTestExpiryWindow,
  createTestUser,
  deleteTestBlueskyLinkFixtures,
  getTestBlueskyLinkAuthorizationRow,
  getTestBlueskyLinkedAccountRow,
  insertTestBlueskyLinkedAccount,
  insertTestBlueskyLinkCompletion,
  testBlueskyLinkCompletionExists,
} from '@voucha/test-helpers'
import { v7 } from 'uuid'
import { acquirePaymentOperationRetentionTestLock } from '@voucha/test-helpers/payment-operation-retention'
import { useCopyrightOperationalCursorReservation } from '@voucha/test-helpers/copyright-operational-cursor-reservation'
import {
  cleanupAbandonedBlueskyLinkSessions,
  cleanupExpiredBlueskyLinkCompletions,
} from '../cleanup-bluesky.mts'
import { runDataRetentionCleanup } from '../cleanup.mts'

const DAY_MS = 24 * 60 * 60 * 1000

describe('runDataRetentionCleanup', () => {
  useCopyrightOperationalCursorReservation()
  // no-mistakes-timeout-reason: shared-database setup and multi-row writes exceed the 5s default in CI
  it('returns per-cleanup deletion summaries', async () => {
    const moderationLock = await acquireModerationOperationRetentionTestLock()
    onTestFinished(() => moderationLock.release())
    const lock = await acquirePaymentOperationRetentionTestLock()
    onTestFinished(() => lock.release())
    const now = new Date()
    const limits = { batchSize: 10, maxBatches: 10 }
    const emptyWindow = {
      lowerBoundDate: new Date(now.getTime() + DAY_MS),
      now,
    }

    const result = await runDataRetentionCleanup(limits, {
      copyrightGuestCapabilityIds: [],
      copyrightUnlinkedEmailIntakeIds: [],
      voteBallotIdsByTable: {},
      userAgentStringIds: [],
      retainedIdentityRootIds: {},
      retainedRelationIdentityKeys: {},
      retainedMediaBindingIds: [],
      legalRecords: { recordIds: [] },
      softDeletedUsers: emptyWindow,
      histories: emptyWindow,
      orphanedOAuthAccounts: emptyWindow,
      oauthFriendEdges: { now: new Date('1970-01-02T00:00:00.000Z') },
      expiredOAuthAuthorizations: { authorizationIds: [] },
      expiredOAuthServerArtifacts: emptyWindow,
      expiredBlueskyLinkCompletions: emptyWindow,
      abandonedBlueskyLinkSessions: emptyWindow,
      expiredContributionAdmissions: emptyWindow,
      expiredContributionQuotaConsumptions: emptyWindow,
      expiredTopicImportAttempts: emptyWindow,
      terminalNotificationPushIntents: emptyWindow,
      deliveredMembershipEntitlementEffects: emptyWindow,
      stripeLeftBillingReports: emptyWindow,
      endedMembershipRenewalNotices: emptyWindow,
      terminalGooglePlayAcknowledgments: emptyWindow,
      terminalStripeEventWork: emptyWindow,
      abandonedMembershipPurchaseIntents: emptyWindow,
      emailAddressLoginTokens: emptyWindow,
      phoneNumberLoginTokens: emptyWindow,
      authenticationChallenges: emptyWindow,
      expiredUserSessions: emptyWindow,
      webPushSubscriptionTombstones: emptyWindow,
      oldModerationQueueClaims: emptyWindow,
      oldModerationMediaReveals: emptyWindow,
      federationRetention: { now: new Date(0) },
      textEmbeddingCache: emptyWindow,
      terminalEmbeddingBatches: emptyWindow,
      oldMediaDeliveryChanges: emptyWindow,
      classifierRecords: emptyWindow,
      sesBounceEvents: emptyWindow,
      systemPrunedNotifications: emptyWindow,
      userDeletedNotifications: emptyWindow,
      moderationEmailSends: emptyWindow,
      agentModerations: { ...emptyWindow, postIds: [] },
    })

    expect(result.retainedIdentityRoots).toEqual([])
    expect(result.retainedRelationIdentities).toEqual([])
    expect(result.retainedMediaBindings).toEqual({ scanned: 0, deleted: 0, hasMore: false })
    expect(result.agentModerations).toEqual({
      scanned: 0,
      deleted: 0,
      hasMore: false,
      continuation: null,
    })
    expect(result).toMatchObject({
      copyrightGuestCapabilities: { scanned: 0, deleted: 0, hasMore: false },
      copyrightUnlinkedEmailIntakes: { scanned: 0, erased: 0, hasMore: false },
      softDeletedUsers: { deleted: 0, hasMore: false },
      histories: {
        dynamic_configuration_revisions: { scanned: 0, changed: 0, hasMore: false },
      },
      orphanedOAuthAccounts: { deleted: 0, hasMore: false },
      oauthFriendEdges: { deleted: 0, resolved: 0, hasMore: false },
      expiredOAuthAuthorizations: { deleted: 0, hasMore: false },
      expiredOAuthServerArtifacts: { deleted: 0, hasMore: false },
      expiredBlueskyLinkCompletions: { deleted: 0, hasMore: false },
      abandonedBlueskyLinkSessions: { deleted: 0, hasMore: false },
      expiredContributionAdmissions: { deleted: 0, hasMore: false },
      expiredContributionQuotaConsumptions: { deleted: 0, hasMore: false },
      expiredTopicImportAttempts: { deleted: 0, hasMore: false },
      terminalNotificationPushIntents: { deleted: 0, hasMore: false },
      deliveredMembershipEntitlementEffects: { deleted: 0, hasMore: false },
      stripeLeftBillingReports: { deleted: 0, hasMore: false },
      endedMembershipRenewalNotices: { deleted: 0, hasMore: false },
      terminalGooglePlayAcknowledgments: { deleted: 0, hasMore: false },
      terminalStripeEventWork: { deleted: 0, hasMore: false },
      abandonedMembershipPurchaseIntents: { deleted: 0, hasMore: false },
      emailAddressLoginTokens: { deleted: 0, hasMore: false, continuation: null },
      phoneNumberLoginTokens: { deleted: 0, hasMore: false, continuation: null },
      authenticationChallenges: { deleted: 0, hasMore: false, continuation: null },
      expiredUserSessions: { deleted: 0, hasMore: false, continuation: null },
      webPushSubscriptionTombstones: { deleted: 0, hasMore: false, continuation: null },
      oldModerationQueueClaims: { deleted: 0, hasMore: false, cursorId: null },
      oldModerationMediaReveals: { deleted: 0, hasMore: false, cursorId: null },
      classifierRecords: {
        runCandidates: { scanned: 0, deleted: 0, hasMore: false },
        agentTopics: { scanned: 0, deleted: 0, hasMore: false },
        runs: { scanned: 0, deleted: 0, hasMore: false },
        calls: { scanned: 0, deleted: 0, hasMore: false },
        batches: { scanned: 0, deleted: 0, hasMore: false },
        identities: { scanned: 0, deleted: 0, hasMore: false },
      },
      sesBounceEvents: { deleted: 0, hasMore: false },
      systemPrunedNotifications: { deleted: 0, hasMore: false },
      userDeletedNotifications: { deleted: 0, hasMore: false },
      moderationEmailSends: { deleted: 0, hasMore: false },
    })
  }, 30_000)
})

describe('cleanupAbandonedBlueskyLinkSessions', () => {
  it('pages only through owned abandoned sessions inside an expiry window', async () => {
    const user = await createTestUser()
    const window = createTestExpiryWindow()
    const authorizationIds = Array.from({ length: 5 }, () => v7())
    onTestFinished(async () => deleteTestBlueskyLinkFixtures({ authorizationIds }))
    const expiries = [
      window.beforeLowerBoundDate,
      window.firstEligibleDate,
      window.secondEligibleDate,
      window.now,
      window.afterUpperBoundDate,
    ]
    const accounts = await Promise.all(
      authorizationIds.map((authorizationId, index) =>
        insertTestBlueskyLinkedAccount({
          userId: null,
          linkingUserId: user.id,
          authorizationId,
          authorizationExpiresAt: expiries[index],
          handle: null,
        }),
      ),
    )

    await expect(
      cleanupAbandonedBlueskyLinkSessions({
        batchSize: 1,
        maxBatches: 1,
        lowerBoundDate: window.lowerBoundDate,
        now: window.now,
      }),
    ).resolves.toEqual({ deleted: 1, hasMore: true })
    expect(await getTestBlueskyLinkedAccountRow(accounts[1]!.bluesky_did)).toBeNull()
    expect(await getTestBlueskyLinkedAccountRow(accounts[2]!.bluesky_did)).not.toBeNull()

    await expect(
      cleanupAbandonedBlueskyLinkSessions({
        batchSize: 1,
        maxBatches: window.maxBatches,
        lowerBoundDate: window.lowerBoundDate,
        now: window.now,
      }),
    ).resolves.toEqual({ deleted: 1, hasMore: false })
    expect(await getTestBlueskyLinkedAccountRow(accounts[0]!.bluesky_did)).not.toBeNull()
    expect(await getTestBlueskyLinkedAccountRow(accounts[2]!.bluesky_did)).toBeNull()
    expect(await getTestBlueskyLinkedAccountRow(accounts[3]!.bluesky_did)).not.toBeNull()
    expect(await getTestBlueskyLinkedAccountRow(accounts[4]!.bluesky_did)).not.toBeNull()
  })
})

describe('cleanupExpiredBlueskyLinkCompletions', () => {
  it('bounds authorization and completion expiry triggers independently', async () => {
    const user = await createTestUser()
    const window = createTestExpiryWindow()
    const authorizationIds = Array.from({ length: 4 }, () => v7())
    onTestFinished(async () => deleteTestBlueskyLinkFixtures({ authorizationIds }))
    const accounts = await Promise.all([
      insertNativePending(user.id, authorizationIds[0]!, window.firstEligibleDate),
      insertNativePending(user.id, authorizationIds[1]!, window.afterUpperBoundDate),
      insertNativePending(user.id, authorizationIds[2]!, window.beforeLowerBoundDate),
      insertNativePending(user.id, authorizationIds[3]!, window.now),
    ])
    await Promise.all([
      insertCompletion(user.id, accounts[0]!, window.afterUpperBoundDate),
      insertCompletion(user.id, accounts[1]!, window.secondEligibleDate),
      insertCompletion(user.id, accounts[2]!, window.afterUpperBoundDate),
      insertCompletion(user.id, accounts[3]!, window.now),
    ])

    await expect(
      cleanupExpiredBlueskyLinkCompletions({
        maxBatches: window.maxBatches,
        lowerBoundDate: window.lowerBoundDate,
        now: window.now,
      }),
    ).resolves.toEqual({ deleted: 2, hasMore: false })

    for (const index of [0, 1]) {
      expect(await getTestBlueskyLinkAuthorizationRow(authorizationIds[index]!)).toMatchObject({
        status: 'expired',
      })
      expect(await getTestBlueskyLinkedAccountRow(accounts[index]!.bluesky_did)).toBeNull()
    }
    for (const index of [2, 3]) {
      expect(await getTestBlueskyLinkAuthorizationRow(authorizationIds[index]!)).toMatchObject({
        status: 'handoff_ready',
      })
      expect(await getTestBlueskyLinkedAccountRow(accounts[index]!.bluesky_did)).not.toBeNull()
    }
  })

  it('deletes only non-handoff completions inside the expiry window', async () => {
    const user = await createTestUser()
    const window = createTestExpiryWindow()
    const authorizationIds = Array.from({ length: 3 }, () => v7())
    onTestFinished(async () => deleteTestBlueskyLinkFixtures({ authorizationIds }))
    const accounts = await Promise.all(
      authorizationIds.map(authorizationId =>
        insertTestBlueskyLinkedAccount({
          userId: null,
          linkingUserId: user.id,
          authorizationId,
          nativeFlowId: authorizationId,
        }),
      ),
    )
    await Promise.all([
      insertCompletion(user.id, accounts[0]!, window.beforeLowerBoundDate, false),
      insertCompletion(user.id, accounts[1]!, window.firstEligibleDate, false),
      insertCompletion(user.id, accounts[2]!, window.now, false),
    ])

    await expect(
      cleanupExpiredBlueskyLinkCompletions({
        maxBatches: window.maxBatches,
        lowerBoundDate: window.lowerBoundDate,
        now: window.now,
      }),
    ).resolves.toEqual({ deleted: 1, hasMore: false })
    expect(await testBlueskyLinkCompletionExists(authorizationIds[0]!)).toBe(true)
    expect(await testBlueskyLinkCompletionExists(authorizationIds[1]!)).toBe(false)
    expect(await testBlueskyLinkCompletionExists(authorizationIds[2]!)).toBe(true)
    for (const account of accounts) {
      expect(await getTestBlueskyLinkedAccountRow(account.bluesky_did)).not.toBeNull()
    }
  })
})

async function insertNativePending(userId: string, authorizationId: string, expiresAt: Date) {
  return insertTestBlueskyLinkedAccount({
    userId: null,
    handle: null,
    linkingUserId: userId,
    authorizationId,
    nativeFlowId: authorizationId,
    authorizationExpiresAt: expiresAt,
  })
}

async function insertCompletion(
  userId: string,
  account: { bluesky_did: string; link_authorization_id: string },
  expiresAt: Date,
  claimOwnership = true,
) {
  await insertTestBlueskyLinkCompletion({
    flowId: account.link_authorization_id,
    userId,
    did: account.bluesky_did,
    expiresAt,
    claimOwnership,
  })
}
