'use client'

import { useCallback, useEffect, useRef, useTransition } from 'react'
import type { ApiError } from '@vouchington/api-client'
import { focusIfLost } from '@/lib/focus/focus-if-lost'
import type { useTranslations } from '@/lib/i18n/use-translations'
import onError from '@/lib/on-error'

// The header or card survives when the refresh replaces Join with an archive notice.
export function useRejectedJoinFocus(refreshDirectory?: () => Promise<void>) {
  const [pending, startTransition] = useTransition()
  const rejected = useRef(false)
  // Clear the request after the refresh commits, even when Join stayed in place.
  useEffect(() => {
    if (!pending) rejected.current = false
  }, [pending])

  const replacement = useCallback((element: HTMLElement | null) => {
    if (rejected.current) focusIfLost(element)
  }, [])
  function refresh(reload: () => void) {
    rejected.current = true
    if (refreshDirectory) {
      // Disable pagination immediately. The transition only tracks the card's focus handoff.
      const refreshing = refreshDirectory()
      startTransition(() => refreshing)
    } else {
      startTransition(reload)
    }
  }
  return { replacement, refresh, pending }
}

export function showMembershipRejection(
  err: ApiError,
  t: ReturnType<typeof useTranslations>,
  joining: boolean,
) {
  const displayMessageByCode = {
    ACCOUNT_SUSPENDED: t('extracted.accountStatus.page.yourAccountHasBeenSuspended_b51655b9'),
    BOT_CHALLENGE_REQUIRED: t('shared.botChallenge.completeToContinue'),
    ...(joining && {
      COMMUNITY_APPROVED_MEMBERS_ONLY: t('shared.membership.joinApprovedOnly'),
      COMMUNITY_BANNED: t('shared.membership.joinBanned'),
      COMMUNITY_MEMBERSHIP_LIMIT_REACHED: t('shared.membership.joinLimitReached'),
    }),
  }
  onError(err, {
    fallback: joining
      ? t('shared.membership.joinUnavailable')
      : t('shared.membership.leaveUnavailable'),
    displayMessageByCode,
    useServerMessage: err.code !== undefined && Object.hasOwn(displayMessageByCode, err.code),
  })
}
