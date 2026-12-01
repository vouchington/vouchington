import { describe, expect, it } from 'vitest'
import {
  CONTRIBUTING_USER_AGE_MS,
  createTestUserWithAge,
  executeTestAdmittedPost,
} from '@voucha/test-helpers'
import { CONTRIBUTION_QUOTA_EXCEEDED } from '@modules/on-error/error-codes'
import { runContributionAdmission } from './admission.mts'
import { getContributionAdmissionCapacityStatus } from './admission-capacity-status.mts'
import { AUTHORED_CONTRIBUTION_POLICY_DEFAULTS } from './limit-defaults.mts'
import { createContributionPolicyActor } from './policy-actor.mts'
import { resolveContributionPolicy, type ContributionPolicy } from './policy.mts'

function policy(globalLimit: number, typeLimit: number): ContributionPolicy {
  return {
    global: {
      short: { limit: globalLimit, windowSeconds: 3_600 },
      daily: { limit: globalLimit, windowSeconds: 86_400 },
    },
    type: {
      short: { limit: typeLimit, windowSeconds: 3_600 },
      daily: { limit: typeLimit, windowSeconds: 86_400 },
    },
  }
}

describe('comment contribution capacity', () => {
  it('keeps comments out of the shared post limit while limiting comments by their own', async () => {
    const user = await createTestUserWithAge(CONTRIBUTING_USER_AGE_MS)
    const unlimited = {
      short: { limit: -1, windowSeconds: 3_600 },
      daily: { limit: -1, windowSeconds: 86_400 },
    }
    const commentPolicy: ContributionPolicy = { global: unlimited, type: policy(1, 1).type }
    const admit = (source: 'comment' | 'discussion', admissionPolicy: ContributionPolicy) =>
      runContributionAdmission({
        actorId: user.id,
        idempotencyKey: crypto.randomUUID(),
        intent: { request: crypto.randomUUID() },
        source,
        policy: admissionPolicy,
        execute: executeTestAdmittedPost,
      })
    await expect(admit('comment', commentPolicy)).resolves.toMatchObject({ kind: 'created' })
    await expect(admit('comment', commentPolicy)).rejects.toMatchObject({
      code: CONTRIBUTION_QUOTA_EXCEEDED,
      retryAfterSeconds: expect.toSatisfy((seconds: number) => seconds > 0 && seconds <= 86_400),
    })
    await expect(
      getContributionAdmissionCapacityStatus(user.id, 'discussion', policy(1, -1)),
    ).resolves.toEqual({ allowed: true })
    await expect(admit('discussion', policy(1, -1))).resolves.toMatchObject({ kind: 'created' })
    await expect(admit('comment', commentPolicy)).rejects.toMatchObject({
      code: CONTRIBUTION_QUOTA_EXCEEDED,
    })
    await expect(
      getContributionAdmissionCapacityStatus(user.id, 'discussion', policy(1, -1)),
    ).resolves.toMatchObject({ allowed: false, reason: 'global_limit' })
  })

  it('admits a comment after a discussion has used the shared post window', async () => {
    const user = await createTestUserWithAge(CONTRIBUTING_USER_AGE_MS)
    const actor = createContributionPolicyActor(user.id, 'plus')
    const snapshot = Object.fromEntries(
      Object.entries(AUTHORED_CONTRIBUTION_POLICY_DEFAULTS).flatMap(([action, tiers]) =>
        Object.entries(tiers).flatMap(([tier, value]) => [
          [`${action}_${tier}_short_limit`, value.shortLimit],
          [`${action}_${tier}_short_window_seconds`, value.shortWindowSeconds],
          [`${action}_${tier}_daily_limit`, value.dailyLimit],
          [`${action}_${tier}_daily_window_seconds`, value.dailyWindowSeconds],
        ]),
      ),
    )
    const admit = (source: 'comment' | 'discussion') =>
      runContributionAdmission({
        actorId: user.id,
        idempotencyKey: crypto.randomUUID(),
        intent: { request: crypto.randomUUID() },
        source,
        policy: resolveContributionPolicy(snapshot, actor, source),
        execute: executeTestAdmittedPost,
      })
    await expect(admit('discussion')).resolves.toMatchObject({ kind: 'created' })
    await expect(admit('comment')).resolves.toMatchObject({ kind: 'created' })
  })
})
