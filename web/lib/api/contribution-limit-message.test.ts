import { describe, expect, it } from 'vitest'
import { ApiError } from '@vouchington/api-client'
import {
  formatContributionWait,
  getContributionLimitDisplayMessages,
  getContributionWait,
  getContributionWaitSeconds,
  readContributionQuotaError,
} from './contribution-limit-message'

const NOW = Date.parse('2026-12-01T00:00:00Z')
const open = { allowed: true }
const quota = { limit: 0, used: 0 }

describe('formatContributionWait', () => {
  it.each([
    [30, 'in 30 seconds'],
    [61, 'in 2 minutes'],
    [3_600, 'in 1 hour'],
    [3_601, 'in 2 hours'],
    [86_401, 'in 2 days'],
  ])('%i seconds reads %s', (seconds, expected) => {
    expect(formatContributionWait('en-US', seconds)).toBe(expected)
  })
})

describe('getContributionWaitSeconds', () => {
  it('uses the end of the account gate', () => {
    const status = {
      contribution_status: {
        allowed: false,
        reason: 'account_too_new' as const,
        gated_until: '2026-12-04T00:00:00Z',
      },
      daily_quota: quota,
      admission: open,
      can_upgrade: true,
    }
    expect(getContributionWaitSeconds(status, NOW)).toBe(3 * 86_400)
  })

  it('uses the admission retry time when the account is not gated', () => {
    const status = {
      contribution_status: open,
      daily_quota: quota,
      admission: { allowed: false, retry_after_seconds: 1563 },
      can_upgrade: true,
    }
    expect(getContributionWaitSeconds(status, NOW)).toBe(1563)
  })

  it('is null when nothing is waiting', () => {
    const status = {
      contribution_status: open,
      daily_quota: quota,
      admission: open,
      can_upgrade: true,
    }
    expect(getContributionWaitSeconds(status, NOW)).toBeNull()
    expect(getContributionWaitSeconds(null, NOW)).toBeNull()
  })
})

describe('getContributionWait', () => {
  it('is the account wait only while gated until a date', () => {
    const status = {
      contribution_status: {
        allowed: false,
        reason: 'account_too_new' as const,
        gated_until: '2026-12-04T00:00:00Z',
      },
      daily_quota: quota,
      admission: open,
      can_upgrade: true,
    }
    expect(getContributionWait(status, NOW)).toEqual({ kind: 'account', seconds: 3 * 86_400 })
  })

  it('is a limit wait for a gate without a date and for an open account', () => {
    const admission = { allowed: false, retry_after_seconds: 1563 }
    const unverified = {
      contribution_status: { allowed: false, reason: 'email_verification_required' as const },
      daily_quota: quota,
      admission,
      can_upgrade: true,
    }
    const allowed = { contribution_status: open, daily_quota: quota, admission, can_upgrade: false }
    expect(getContributionWait(unverified, NOW)).toEqual({ kind: 'limit', seconds: 1563 })
    expect(getContributionWait(allowed, NOW)).toEqual({ kind: 'limit', seconds: 1563 })
    expect(getContributionWait(null, NOW)).toBeNull()
  })
})

describe('getContributionLimitDisplayMessages', () => {
  const english: Record<string, string> = {
    'shared.contributionLimitPost': 'You have reached the posting limit.',
    'shared.contributionLimitComment': 'You have reached the commenting limit.',
    'shared.contributionLimitSource': 'You have reached the source limit.',
    'shared.contributionLimitCommunity': 'You have reached the community creation limit.',
    'shared.contributionRetryAfter': 'You can try again {wait}.',
    'shared.contributionRetryLater': 'Please try again later.',
  }
  const t = ((key: string, params?: Record<string, string>) =>
    (english[key] ?? key).replace('{wait}', params?.wait ?? '')) as unknown as Parameters<
    typeof getContributionLimitDisplayMessages
  >[0]
  const quotaError = (body: object) =>
    new ApiError('Contribution limit exceeded. Please try again later.', 429, {
      code: 'CONTRIBUTION_QUOTA_EXCEEDED',
      ...body,
    })

  it('names the comment limit and the reset time', () => {
    expect(
      getContributionLimitDisplayMessages(
        t,
        'en-US',
        quotaError({ retry_after_seconds: 540 }),
        'comment',
      ),
    ).toEqual({
      CONTRIBUTION_QUOTA_EXCEEDED:
        'You have reached the commenting limit. You can try again in 9 minutes.',
    })
  })

  it('names the post limit without a time when the server sent none', () => {
    expect(getContributionLimitDisplayMessages(t, 'en-US', quotaError({}), 'post')).toEqual({
      CONTRIBUTION_QUOTA_EXCEEDED: 'You have reached the posting limit. Please try again later.',
    })
  })

  it('leaves other errors alone', () => {
    expect(getContributionLimitDisplayMessages(t, 'en-US', new Error('x'), 'post')).toEqual({})
  })

  it('localizes the posting cooldown with its retry time', () => {
    const error = new ApiError('Please wait before posting again.', 429, {
      code: 'POSTING_COOLDOWN',
      retry_after_seconds: 540,
      can_upgrade: true,
    })
    expect(getContributionLimitDisplayMessages(t, 'en-US', error, 'comment')).toEqual({
      POSTING_COOLDOWN: 'You have reached the commenting limit. You can try again in 9 minutes.',
    })
    expect(readContributionQuotaError(t, 'en-US', error, 'comment')?.canUpgrade).toBe(false)
  })
})

describe('readContributionQuotaError', () => {
  const english: Record<string, string> = {
    'shared.contributionLimitPost': 'You have reached the posting limit.',
    'shared.contributionLimitComment': 'You have reached the commenting limit.',
    'shared.contributionLimitSource': 'You have reached the source limit.',
    'shared.contributionLimitCommunity': 'You have reached the community creation limit.',
    'shared.contributionRetryAfter': 'You can try again {wait}.',
    'shared.contributionRetryLater': 'Please try again later.',
  }
  const t = ((key: string, params?: Record<string, string>) =>
    (english[key] ?? key).replace('{wait}', params?.wait ?? '')) as unknown as Parameters<
    typeof readContributionQuotaError
  >[0]

  it('reads source and community limits with retry_after fallback and can_upgrade', () => {
    expect(
      readContributionQuotaError(
        t,
        'en-US',
        new ApiError('Contribution limit exceeded.', 429, {
          code: 'CONTRIBUTION_QUOTA_EXCEEDED',
          retry_after: 3_600,
          can_upgrade: true,
        }),
        'source',
      ),
    ).toEqual({
      message: 'You have reached the source limit. You can try again in 1 hour.',
      canUpgrade: true,
    })

    expect(
      readContributionQuotaError(
        t,
        'en-US',
        new ApiError('Contribution limit exceeded.', 429, {
          code: 'CONTRIBUTION_QUOTA_EXCEEDED',
          retry_after_seconds: 1_800,
          can_upgrade: false,
        }),
        'community',
      ),
    ).toEqual({
      message: 'You have reached the community creation limit. You can try again in 30 minutes.',
      canUpgrade: false,
    })
  })

  it('maps async source import CONTRIBUTION_LIMIT_EXCEEDED to source limit copy', () => {
    expect(
      readContributionQuotaError(
        t,
        'en-US',
        new ApiError('Source import failed', 422, { code: 'CONTRIBUTION_LIMIT_EXCEEDED' }),
        'source',
      ),
    ).toEqual({
      message: 'You have reached the source limit. Please try again later.',
      canUpgrade: false,
    })
  })
})
