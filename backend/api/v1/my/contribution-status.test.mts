import { describe, it, expect, beforeAll } from 'vitest'
import { createRequest } from '@voucha/test-helpers/api/server'
import {
  CONTRIBUTING_USER_AGE_MS,
  createTestMembership,
  createTestUser,
  createTestUserWithAge,
  overrideDynamicConfigFieldsForTest,
  executeTestAdmittedPost,
} from '@voucha/test-helpers'
import {
  contributionLimitConfig,
  getContributionPolicyConfigSnapshot,
} from '@services/contribution-gating/limits-config'
import { assertWithinContributionActionLimit } from '@services/contribution-gating/limits'
import { runContributionAdmission } from '@services/contribution-gating/admission'
import { createContributionPolicyActor } from '@services/contribution-gating/policy-actor'
import { resolveContributionPolicy } from '@services/contribution-gating/policy'
import type { PrivateUser } from '@services/users/types'

const testContributionLimitFields = () =>
  Object.fromEntries(
    Object.keys(contributionLimitConfig.fieldTypes).map(name => [
      name,
      name.endsWith('_limit') ? 99_999 : contributionLimitConfig.defaultFields[name],
    ]),
  ) as Record<string, number>

describe('GET /api/v1/my/contribution-status', () => {
  let user: PrivateUser

  beforeAll(async () => {
    user = await createTestUser()
  })

  it('gates newly created free accounts', async () => {
    const request = createRequest()
    await request.authenticateAs(user)

    const response = await request.get('/api/v1/my/contribution-status').expect(200)

    // Freshly created test user → account < 7 days old → gated
    expect(response.body.contribution_status.allowed).toBe(false)
    expect(response.body.contribution_status.reason).toBe('account_too_new')
    expect(response.body.contribution_status.gated_until).toBeDefined()
    expect(response.body.daily_quota.limit).toBe(10)
    expect(response.body.daily_quota.used).toBeGreaterThanOrEqual(0)
    expect(response.body).not.toHaveProperty('action_limit')
    expect(response.body.can_upgrade).toBe(true)
  })

  it('returns action-specific limits when action is provided', async () => {
    const request = createRequest()
    await request.authenticateAs(user)

    overrideDynamicConfigFieldsForTest(
      contributionLimitConfig,
      contributionLimitConfig.defaultFields as Record<string, number>,
    )
    try {
      const response = await request.get('/api/v1/my/contribution-status?action=review').expect(200)

      expect(response.body.action_limit).toMatchObject({
        action: 'review',
        tier: 'just_joined',
        daily_window: { limit: 0 },
      })
      expect(response.body.daily_quota.limit).toBe(0)
    } finally {
      overrideDynamicConfigFieldsForTest(contributionLimitConfig, testContributionLimitFields())
    }
  })

  it('reports the paid tier from the membership loaded for the request user', async () => {
    const paidUser = await createTestUserWithAge(CONTRIBUTING_USER_AGE_MS)
    await createTestMembership({ user_id: paidUser.id, plan: 'plus' })
    const request = createRequest()
    await request.authenticateAs(paidUser)

    const response = await request.get('/api/v1/my/contribution-status?action=review').expect(200)

    expect(response.body.action_limit).toMatchObject({ action: 'review', tier: 'plus' })
    expect(response.body.can_upgrade).toBe(false)
  })

  it('computes can_upgrade on the server for free, Plus, Pro, and administrator viewers', async () => {
    const [freeUser, plusUser, proUser, adminUser] = await Promise.all([
      createTestUserWithAge(CONTRIBUTING_USER_AGE_MS),
      createTestUserWithAge(CONTRIBUTING_USER_AGE_MS),
      createTestUserWithAge(CONTRIBUTING_USER_AGE_MS),
      createTestUserWithAge(CONTRIBUTING_USER_AGE_MS, { administrator: true }),
    ])
    await Promise.all([
      createTestMembership({ user_id: plusUser.id, plan: 'plus' }),
      createTestMembership({ user_id: proUser.id, plan: 'pro' }),
    ])

    for (const [viewer, expectedCanUpgrade] of [
      [freeUser, true],
      [plusUser, false],
      [proUser, false],
      [adminUser, false],
    ] as const) {
      const request = createRequest()
      await request.authenticateAs(viewer)
      const [withoutAction, withAction] = await Promise.all([
        request.get('/api/v1/my/contribution-status').expect(200),
        request.get('/api/v1/my/contribution-status?action=review').expect(200),
      ])
      expect(withoutAction.body.can_upgrade).toBe(expectedCanUpgrade)
      expect(withAction.body.can_upgrade).toBe(expectedCanUpgrade)
    }
  })

  it('keeps admission independent from the retired action-window counter', async () => {
    const restore = overrideDynamicConfigFieldsForTest(contributionLimitConfig, {
      review_free_short_limit: 1,
      review_free_daily_limit: 10,
      review_free_short_window_seconds: 60,
    })
    const contributingUser = await createTestUserWithAge(CONTRIBUTING_USER_AGE_MS)
    const request = createRequest()
    await request.authenticateAs(contributingUser)
    try {
      await assertWithinContributionActionLimit(contributingUser, null, 'review')
      const response = await request.get('/api/v1/my/contribution-status?action=review').expect(200)
      expect(response.body).toMatchObject({
        contribution_status: { allowed: true },
        action_limit: { allowed: false },
        admission: { allowed: true },
      })
    } finally {
      restore()
    }
  })

  it('reports exhausted PostgreSQL review admission while action_limit remains allowed', async () => {
    const restore = overrideDynamicConfigFieldsForTest(contributionLimitConfig, {
      authored_post_free_short_limit: 1,
      authored_post_free_daily_limit: 1,
      review_free_short_limit: 2,
      review_free_daily_limit: 2,
    })
    const contributingUser = await createTestUserWithAge(CONTRIBUTING_USER_AGE_MS)
    const request = createRequest()
    await request.authenticateAs(contributingUser)
    try {
      await recordAdmission(contributingUser, 'review')

      const response = await request.get('/api/v1/my/contribution-status?action=review').expect(200)

      expect(response.body).toMatchObject({
        action_limit: { allowed: true },
        admission: { allowed: false, reason: 'global_limit' },
      })
    } finally {
      restore()
    }
  })

  it('reports exhausted PostgreSQL discussion admission without an action limit', async () => {
    const restore = overrideDynamicConfigFieldsForTest(contributionLimitConfig, {
      authored_post_free_short_limit: 1,
      authored_post_free_daily_limit: 1,
      discussion_free_short_limit: 2,
      discussion_free_daily_limit: 2,
    })
    const contributingUser = await createTestUserWithAge(CONTRIBUTING_USER_AGE_MS)
    const request = createRequest()
    await request.authenticateAs(contributingUser)
    try {
      await recordAdmission(contributingUser, 'discussion')

      const response = await request.get('/api/v1/my/contribution-status').expect(200)

      expect(response.body).not.toHaveProperty('action_limit')
      expect(response.body).toMatchObject({
        admission: { allowed: false, reason: 'global_limit' },
      })
    } finally {
      restore()
    }
  })

  it('rejects invalid contribution limit actions', async () => {
    const request = createRequest()
    await request.authenticateAs(user)

    await request.get('/api/v1/my/contribution-status?action=invalid').expect(400)
  })

  it('does not expose authored aggregate or safety policy through the status boundary', async () => {
    const request = createRequest()
    await request.authenticateAs(user)

    await request.get('/api/v1/my/contribution-status?action=authored_post').expect(400)
    await request.get('/api/v1/my/contribution-status?action=safety').expect(400)
    const response = await request.get('/api/v1/my/contribution-status?action=review').expect(200)
    expect(JSON.stringify(response.body)).not.toContain('authored_post')
    expect(JSON.stringify(response.body)).not.toContain('safety')
  })
})

async function recordAdmission(user: PrivateUser, source: 'discussion' | 'review'): Promise<void> {
  await expect(
    runContributionAdmission({
      actorId: user.id,
      idempotencyKey: crypto.randomUUID(),
      intent: { request: crypto.randomUUID() },
      source,
      policy: resolveContributionPolicy(
        getContributionPolicyConfigSnapshot(),
        createContributionPolicyActor(user.id, null),
        source,
      ),
      execute: executeTestAdmittedPost,
    }),
  ).resolves.toMatchObject({ kind: 'created' })
}
