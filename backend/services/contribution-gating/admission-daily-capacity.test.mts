import { describe, expect, it } from 'vitest'
import {
  CONTRIBUTING_USER_AGE_MS,
  createTestUserWithAge,
  executeTestAdmittedPost,
} from '@voucha/test-helpers'
import { CONTRIBUTION_QUOTA_EXCEEDED } from '@modules/on-error/error-codes'
import { runContributionAdmission } from './admission.mts'
import type { ContributionDailyOnlyPolicy } from './policy.mts'

describe('daily-only contribution admission capacity', () => {
  it('returns retryAfterSeconds when the daily-only policy exceeds capacity', async () => {
    const user = await createTestUserWithAge(CONTRIBUTING_USER_AGE_MS)
    const policy: ContributionDailyOnlyPolicy = {
      kind: 'daily_only',
      global: { limit: 1, windowSeconds: 86_400 },
      type: { limit: 1, windowSeconds: 86_400 },
    }
    await runContributionAdmission({
      actorId: user.id,
      idempotencyKey: crypto.randomUUID(),
      intent: { request: crypto.randomUUID() },
      source: 'topic_recommendation',
      policy,
      execute: executeTestAdmittedPost,
    })

    await expect(
      runContributionAdmission({
        actorId: user.id,
        idempotencyKey: crypto.randomUUID(),
        intent: { request: crypto.randomUUID() },
        source: 'topic_recommendation',
        policy,
        execute: executeTestAdmittedPost,
      }),
    ).rejects.toMatchObject({
      code: CONTRIBUTION_QUOTA_EXCEEDED,
      status: 429,
      retryAfterSeconds: expect.toSatisfy(
        (seconds: number) => Number.isInteger(seconds) && seconds > 0 && seconds <= 86_400,
      ),
    })
  })

  it('rejects a zero daily limit without retryAfterSeconds', async () => {
    const user = await createTestUserWithAge(CONTRIBUTING_USER_AGE_MS)
    const policy: ContributionDailyOnlyPolicy = {
      kind: 'daily_only',
      global: { limit: 1, windowSeconds: 86_400 },
      type: { limit: 0, windowSeconds: 86_400 },
    }

    let caught: unknown
    try {
      await runContributionAdmission({
        actorId: user.id,
        idempotencyKey: crypto.randomUUID(),
        intent: { request: crypto.randomUUID() },
        source: 'topic_recommendation',
        policy,
        execute: executeTestAdmittedPost,
      })
    } catch (err) {
      caught = err
    }
    expect(caught).toMatchObject({
      code: CONTRIBUTION_QUOTA_EXCEEDED,
      status: 429,
    })
    expect(caught).not.toHaveProperty('retryAfterSeconds')
  })
})
