import { describe, expect, it, onTestFinished, vi } from 'vitest'
import { overrideUncheckedDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import {
  ACTIVITYPUB_INBOX_LIMITS,
  BOT_CHALLENGE_ATTEMPT_LIMITS,
  getActivityPubInboxAttemptMaxRequests,
  getActivityPubInboxAttemptWindowSeconds,
  getActivityPubInboxMaxRequests,
  getActivityPubInboxWindowSeconds,
  getAnonThreshold,
  getAnonTtl,
  getAttestedMultiplier,
  getBotChallengeAttemptMaxRequests,
  getBotChallengeAttemptWindowSeconds,
  getRouteConfig,
  isRouteRateLimitEnabled,
  routeRateLimitConfig,
} from './config.mts'

describe('route rate-limit config values', () => {
  it('keeps event batches out of the default POST write quota', () => {
    expect(getRouteConfig('POST:/api/v1/events')).toEqual({ category: 'beacon' })
  })

  it('ignores the Playwright bypass in deployed environments', () => {
    onTestFinished(() => {
      vi.unstubAllEnvs()
    })
    onTestFinished(
      overrideUncheckedDynamicConfigFieldsForTest(routeRateLimitConfig, { enabled: true }),
    )
    vi.stubEnv('PLAYWRIGHT_TEST', 'true')
    vi.stubEnv('ENVIRONMENT', 'development')
    expect(isRouteRateLimitEnabled()).toBe(false)
    for (const environment of ['staging', 'production']) {
      vi.stubEnv('ENVIRONMENT', environment)
      expect(isRouteRateLimitEnabled()).toBe(true)
    }
  })

  it('keeps route limiting enabled when the kill-switch value is malformed', () => {
    for (const value of [null, 0, 'false']) {
      const restore = overrideUncheckedDynamicConfigFieldsForTest(routeRateLimitConfig, {
        enabled: value,
      })
      expect(isRouteRateLimitEnabled()).toBe(true)
      restore()
    }
  })

  it('uses bounded callback-specific threshold and window values', () => {
    const restore = overrideUncheckedDynamicConfigFieldsForTest(routeRateLimitConfig, {
      anon_oauth_callback: 600,
      anon_oauth_callback_ttl: 120,
    })
    onTestFinished(restore)

    expect(getAnonThreshold('oauth_callback')).toBe(600)
    expect(getAnonTtl('oauth_callback')).toBe(120)

    for (const value of [0, 1.5, Number.NaN, Number.POSITIVE_INFINITY, 2 ** 53]) {
      const restoreInvalidThreshold = overrideUncheckedDynamicConfigFieldsForTest(
        routeRateLimitConfig,
        { anon_oauth_callback: value },
      )
      expect(getAnonThreshold('oauth_callback')).toBe(300)
      restoreInvalidThreshold()

      const restoreInvalidTtl = overrideUncheckedDynamicConfigFieldsForTest(routeRateLimitConfig, {
        anon_oauth_callback_ttl: value,
      })
      expect(getAnonTtl('oauth_callback')).toBe(60)
      restoreInvalidTtl()
    }
  })

  it.each([
    ['read', 'anon_read', 180],
    ['write', 'anon_write', 15],
    ['sensitive', 'anon_sensitive', 5],
  ] as const)(
    'falls back unless anonymous %s thresholds are positive safe integers',
    (category, field, fallback) => {
      const invalidValues = [1.5, 0, -1, Number.NaN, Number.POSITIVE_INFINITY, 2 ** 53]
      for (const value of invalidValues) {
        const restore = overrideUncheckedDynamicConfigFieldsForTest(routeRateLimitConfig, {
          [field]: value,
        })
        expect(getAnonThreshold(category)).toBe(fallback)
        restore()
      }
    },
  )

  it.each([
    ['read', 'anon_read_ttl'],
    ['write', 'anon_write_ttl'],
    ['sensitive', 'anon_sensitive_ttl'],
  ] as const)(
    'falls back unless anonymous %s TTLs are positive safe integers',
    (category, field) => {
      const invalidValues = [1.5, 0, -1, Number.NaN, Number.POSITIVE_INFINITY, 2 ** 53]
      for (const value of invalidValues) {
        const restore = overrideUncheckedDynamicConfigFieldsForTest(routeRateLimitConfig, {
          [field]: value,
        })
        expect(getAnonTtl(category)).toBe(60)
        restore()
      }
    },
  )

  it('falls back unless the attested multiplier is a positive finite number', () => {
    const invalidValues = [0, -1, Number.NaN, Number.POSITIVE_INFINITY, 100.1]
    for (const value of invalidValues) {
      const restore = overrideUncheckedDynamicConfigFieldsForTest(routeRateLimitConfig, {
        attested_multiplier: value,
      })
      expect(getAttestedMultiplier()).toBe(1)
      restore()
    }
  })

  it.each([
    [
      ACTIVITYPUB_INBOX_LIMITS.attemptMaxRequests.min,
      ACTIVITYPUB_INBOX_LIMITS.attemptWindowSeconds.min,
    ],
    [600, 90],
    [
      ACTIVITYPUB_INBOX_LIMITS.attemptMaxRequests.max,
      ACTIVITYPUB_INBOX_LIMITS.attemptWindowSeconds.max,
    ],
  ])('returns valid configured ActivityPub attempt values', (maxRequests, windowSeconds) => {
    onTestFinished(
      overrideUncheckedDynamicConfigFieldsForTest(routeRateLimitConfig, {
        activitypub_inbox_attempt_max_requests: maxRequests,
        activitypub_inbox_attempt_window_seconds: windowSeconds,
      }),
    )

    expect(getActivityPubInboxAttemptMaxRequests()).toBe(maxRequests)
    expect(getActivityPubInboxAttemptWindowSeconds()).toBe(windowSeconds)
  })

  it('falls back unless ActivityPub attempt values are bounded safe integers', () => {
    const invalidValues = [1.5, 0, -1, Number.NaN, Number.POSITIVE_INFINITY, 2 ** 53]
    for (const value of [...invalidValues, ACTIVITYPUB_INBOX_LIMITS.attemptMaxRequests.max + 1]) {
      const restore = overrideUncheckedDynamicConfigFieldsForTest(routeRateLimitConfig, {
        activitypub_inbox_attempt_max_requests: value,
      })
      expect(getActivityPubInboxAttemptMaxRequests()).toBe(300)
      restore()
    }

    for (const value of [...invalidValues, ACTIVITYPUB_INBOX_LIMITS.attemptWindowSeconds.max + 1]) {
      const restore = overrideUncheckedDynamicConfigFieldsForTest(routeRateLimitConfig, {
        activitypub_inbox_attempt_window_seconds: value,
      })
      expect(getActivityPubInboxAttemptWindowSeconds()).toBe(60)
      restore()
    }
  })

  it.each([
    [ACTIVITYPUB_INBOX_LIMITS.maxRequests.min, ACTIVITYPUB_INBOX_LIMITS.windowSeconds.min],
    [120, 90],
    [ACTIVITYPUB_INBOX_LIMITS.maxRequests.max, ACTIVITYPUB_INBOX_LIMITS.windowSeconds.max],
  ])('returns valid configured ActivityPub values', (maxRequests, windowSeconds) => {
    onTestFinished(
      overrideUncheckedDynamicConfigFieldsForTest(routeRateLimitConfig, {
        activitypub_inbox_max_requests: maxRequests,
        activitypub_inbox_window_seconds: windowSeconds,
      }),
    )

    expect(getActivityPubInboxMaxRequests()).toBe(maxRequests)
    expect(getActivityPubInboxWindowSeconds()).toBe(windowSeconds)
  })

  it('falls back unless ActivityPub count and window values are bounded safe integers', () => {
    const invalidValues = [1.5, 0, -1, Number.NaN, Number.POSITIVE_INFINITY, 2 ** 53]
    for (const value of [...invalidValues, ACTIVITYPUB_INBOX_LIMITS.maxRequests.max + 1]) {
      const restore = overrideUncheckedDynamicConfigFieldsForTest(routeRateLimitConfig, {
        activitypub_inbox_max_requests: value,
      })
      expect(getActivityPubInboxMaxRequests()).toBe(60)
      restore()
    }

    for (const value of [...invalidValues, ACTIVITYPUB_INBOX_LIMITS.windowSeconds.max + 1]) {
      const restore = overrideUncheckedDynamicConfigFieldsForTest(routeRateLimitConfig, {
        activitypub_inbox_window_seconds: value,
      })
      expect(getActivityPubInboxWindowSeconds()).toBe(60)
      restore()
    }
  })

  it.each([
    [
      BOT_CHALLENGE_ATTEMPT_LIMITS.maxRequests.min,
      BOT_CHALLENGE_ATTEMPT_LIMITS.windowSeconds.min,
    ],
    [45, 120],
    [
      BOT_CHALLENGE_ATTEMPT_LIMITS.maxRequests.max,
      BOT_CHALLENGE_ATTEMPT_LIMITS.windowSeconds.max,
    ],
  ])('returns valid configured bot-challenge attempt values', (maxRequests, windowSeconds) => {
    onTestFinished(
      overrideUncheckedDynamicConfigFieldsForTest(routeRateLimitConfig, {
        bot_challenge_attempt_max_requests: maxRequests,
        bot_challenge_attempt_window_seconds: windowSeconds,
      }),
    )

    expect(getBotChallengeAttemptMaxRequests()).toBe(maxRequests)
    expect(getBotChallengeAttemptWindowSeconds()).toBe(windowSeconds)
  })

  it('falls back unless bot-challenge attempt values are bounded safe integers', () => {
    const invalidValues = [1.5, 0, -1, Number.NaN, Number.POSITIVE_INFINITY, 2 ** 53]
    for (const value of [...invalidValues, BOT_CHALLENGE_ATTEMPT_LIMITS.maxRequests.max + 1]) {
      const restore = overrideUncheckedDynamicConfigFieldsForTest(routeRateLimitConfig, {
        bot_challenge_attempt_max_requests: value,
      })
      expect(getBotChallengeAttemptMaxRequests()).toBe(30)
      restore()
    }

    for (const value of [...invalidValues, BOT_CHALLENGE_ATTEMPT_LIMITS.windowSeconds.max + 1]) {
      const restore = overrideUncheckedDynamicConfigFieldsForTest(routeRateLimitConfig, {
        bot_challenge_attempt_window_seconds: value,
      })
      expect(getBotChallengeAttemptWindowSeconds()).toBe(60)
      restore()
    }
  })
})
