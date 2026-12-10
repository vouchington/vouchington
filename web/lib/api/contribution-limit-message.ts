import { ApiError } from '@vouchington/api-client'
import type { ContributionStatusResponseBody } from '@/types/api-responses/urls-onboarding-and-trends'
import type { useTranslations } from '@/lib/i18n/use-translations'

type Translate = ReturnType<typeof useTranslations>

const CONTRIBUTION_QUOTA_EXCEEDED = 'CONTRIBUTION_QUOTA_EXCEEDED'
const CONTRIBUTION_LIMIT_EXCEEDED = 'CONTRIBUTION_LIMIT_EXCEEDED'
const POSTING_COOLDOWN = 'POSTING_COOLDOWN'

export type ContributionLimitKind = 'post' | 'comment' | 'source' | 'community'

export type ContributionQuotaError = {
  message: string
  canUpgrade: boolean
}

/** `account` is the new-account gate; `limit` is a posting limit that resets on its own. */
export type ContributionWait = { kind: 'account' | 'limit'; seconds: number }

const MINUTE = 60
const HOUR = 3_600
const DAY = 86_400

/** Wait for a gated account, from the status the server computed for it. Null when not waiting. */
export function getContributionWaitSeconds(
  status: ContributionStatusResponseBody | null | undefined,
  nowMs: number,
): number | null {
  if (!status) return null
  const gatedUntil = status.contribution_status.gated_until
  if (!status.contribution_status.allowed && gatedUntil !== undefined) {
    const seconds = Math.ceil((Date.parse(gatedUntil) - nowMs) / 1_000)
    return seconds > 0 ? seconds : null
  }
  const retryAfter = status.admission.retry_after_seconds
  return !status.admission.allowed && retryAfter !== undefined && retryAfter > 0 ? retryAfter : null
}

/**
 * The wait and which gate it comes from. Only a status with `gated_until` is the new-account
 * wait; every other wait comes from the admission limit.
 */
export function getContributionWait(
  status: ContributionStatusResponseBody | null | undefined,
  nowMs: number,
): ContributionWait | null {
  const seconds = getContributionWaitSeconds(status, nowMs)
  if (seconds === null || !status) return null
  const isAccountGate =
    !status.contribution_status.allowed && status.contribution_status.gated_until !== undefined
  return { kind: isAccountGate ? 'account' : 'limit', seconds }
}

/** "in 26 minutes", in the viewer's locale, rounded up to the unit that fits the wait. */
export function formatContributionWait(locale: string, seconds: number): string {
  const formatter = new Intl.RelativeTimeFormat(locale, { numeric: 'always' })
  if (seconds < MINUTE) return formatter.format(Math.max(1, Math.ceil(seconds)), 'second')
  if (seconds < HOUR) return formatter.format(Math.ceil(seconds / MINUTE), 'minute')
  if (seconds < DAY) return formatter.format(Math.ceil(seconds / HOUR), 'hour')
  return formatter.format(Math.ceil(seconds / DAY), 'day')
}

export function getContributionRetryMessage(
  t: Translate,
  locale: string,
  seconds: number | null,
): string {
  return seconds === null
    ? t('shared.contributionRetryLater')
    : t('shared.contributionRetryAfter', { wait: formatContributionWait(locale, seconds) })
}

/** Two sentences as one line of copy; the one place the pair is joined. */
export function joinContributionSentences(first: string, second: string): string {
  return `${first} ${second}`
}

function getContributionLimitIntro(t: Translate, kind: ContributionLimitKind): string {
  switch (kind) {
    case 'comment':
      return t('shared.contributionLimitComment')
    case 'source':
      return t('shared.contributionLimitSource')
    case 'community':
      return t('shared.contributionLimitCommunity')
    case 'post':
      return t('shared.contributionLimitPost')
  }
}

/** "You have reached the posting limit. You can try again in 26 minutes." */
export function getContributionLimitSentence(
  t: Translate,
  locale: string,
  kind: ContributionLimitKind,
  seconds: number | null,
): string {
  return joinContributionSentences(
    getContributionLimitIntro(t, kind),
    getContributionRetryMessage(t, locale, seconds),
  )
}

/** The line under a gated action: the new-account wait, or the posting limit and its reset. */
export function getContributionWaitSentence(
  t: Translate,
  locale: string,
  wait: ContributionWait,
): string {
  return wait.kind === 'account'
    ? t('shared.contributionAccountWaitPosting', {
        wait: formatContributionWait(locale, wait.seconds),
      })
    : getContributionLimitSentence(t, locale, 'post', wait.seconds)
}

/**
 * Parses a contribution quota error (`CONTRIBUTION_QUOTA_EXCEEDED`, or `CONTRIBUTION_LIMIT_EXCEEDED`
 * for source imports) into a localized retry sentence and the server-provided `canUpgrade` flag.
 */
export function readContributionQuotaError(
  t: Translate,
  locale: string,
  error: unknown,
  kind: ContributionLimitKind,
): ContributionQuotaError | null {
  if (
    !(error instanceof ApiError) ||
    (error.code !== CONTRIBUTION_QUOTA_EXCEEDED &&
      !((kind === 'post' || kind === 'comment') && error.code === POSTING_COOLDOWN) &&
      !(kind === 'source' && error.code === CONTRIBUTION_LIMIT_EXCEEDED))
  ) {
    return null
  }
  const data = error.data as
    | { retry_after_seconds?: unknown; retry_after?: unknown; can_upgrade?: unknown }
    | null
    | undefined
  const retryAfter =
    typeof data?.retry_after_seconds === 'number' && data.retry_after_seconds > 0
      ? data.retry_after_seconds
      : typeof data?.retry_after === 'number' && data.retry_after > 0
        ? data.retry_after
        : null
  return {
    message: getContributionLimitSentence(t, locale, kind, retryAfter),
    canUpgrade: error.code !== POSTING_COOLDOWN && data?.can_upgrade === true,
  }
}

/**
 * Names the limit that was hit and when it resets. Keyed by the server's error code, so the
 * server's English prose never reaches the screen. Spread into `displayMessageByCode`.
 */
export function getContributionLimitDisplayMessages(
  t: Translate,
  locale: string,
  error: unknown,
  kind: ContributionLimitKind,
): Record<string, string> {
  const quota = readContributionQuotaError(t, locale, error, kind)
  if (!quota) return {}
  return error instanceof ApiError && error.code ? { [error.code]: quota.message } : {}
}
