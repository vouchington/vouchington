'use client'

import { useState } from 'react'
import { ApiError } from '@vouchington/api-client'
import { useRouter, usePathname } from 'next/navigation'
import Link from 'next/link'
import onError from '@/lib/on-error'
import { Button } from '@/components/ui/button'
import { joinCommunity, leaveCommunity } from '@/lib/api/client'
import { useAuth } from '@/lib/auth/context'
import { COMMUNITY_MEMBERSHIP_CHANGED_EVENT } from '@/lib/communities/membership-event'
import { createCommunityPathname } from '@/lib/links/entity-href'
import type { CommunityMember, CommunityVisibility } from '@/types/api-responses'
import { useDidHydrate } from '@/hooks/use-did-hydrate'
import { useTranslations } from '@/lib/i18n/use-translations'
import { showMembershipRejection, type useRejectedJoinFocus } from './join-rejection'

interface JoinButtonProps {
  joinFocus?: ReturnType<typeof useRejectedJoinFocus>
  communitySlug: string
  visibility: CommunityVisibility
  membership?: CommunityMember | null
  hasPendingApplication?: boolean
  hasActiveBan?: boolean
}

export default function JoinButton({
  communitySlug,
  joinFocus,
  visibility,
  membership,
  hasPendingApplication,
  hasActiveBan,
}: JoinButtonProps) {
  const t = useTranslations()
  const didHydrate = useDidHydrate()
  const { refresh } = useRouter()
  const pathname = usePathname()
  const { currentUser } = useAuth()
  const [saving, setSaving] = useState(false)
  const loading = saving || joinFocus?.pending === true
  const [memberOverride, setMemberOverride] = useState<boolean | null>(null)
  const membershipKey = `${communitySlug}:${membership == null}:${membership?.removed_at ?? ''}`
  const [seenMembershipKey, setSeenMembershipKey] = useState(membershipKey)
  if (seenMembershipKey !== membershipKey) {
    setSeenMembershipKey(membershipKey)
    setMemberOverride(null)
  }

  if (!currentUser) {
    if (hasActiveBan) return null
    const loginHref = `/login?next=${encodeURIComponent(pathname)}`
    return (
      <Button
        size='touchSm'
        asChild
        data-pw='join-button-signed-out'
      >
        <Link
          href={loginHref}
          prefetch={false}
        >
          {t('extracted.communities.joinButton.join_fd30fe68')}
        </Link>
      </Button>
    )
  }

  if (hasActiveBan) {
    return (
      <Button
        asChild
        size='touchSm'
        variant='outline'
      >
        <Link
          ref={joinFocus?.replacement}
          href='/my/bans'
          data-pw='join-button-banned'
          prefetch={false}
        >
          {t('shared.membership.viewBan')}
        </Link>
      </Button>
    )
  }

  const isMember = memberOverride ?? (membership != null && membership.removed_at == null)
  const isPrivate = visibility === 'private'

  if (!isMember && isPrivate && hasPendingApplication) {
    return (
      <span
        ref={joinFocus?.replacement}
        tabIndex={-1}
      >
        <Button
          size='touchSm'
          variant='outline'
          disabled
          data-pw='join-button-application-pending'
        >
          {t('extracted.communities.joinButton.applicationPending_07bf3b11')}
        </Button>
      </span>
    )
  }

  if (!isMember && isPrivate) {
    return (
      <Button
        asChild
        size='touchSm'
        variant='outline'
      >
        <Link
          ref={joinFocus?.replacement}
          href={createCommunityPathname(communitySlug, '/apply')}
          data-pw='join-button-apply-to-join'
          prefetch={false}
        >
          {t('extracted.communities.joinButton.applyToJoin_8e81ad87')}
        </Link>
      </Button>
    )
  }

  async function changeMembership(joining: boolean) {
    setSaving(true)
    try {
      const mutate = joining ? joinCommunity : leaveCommunity
      await mutate(communitySlug)
      setMemberOverride(joining)
      window.dispatchEvent(new Event(COMMUNITY_MEMBERSHIP_CHANGED_EVENT))
      refresh()
    } catch (err) {
      if (err instanceof ApiError && (err.status === 403 || err.status === (joining ? 409 : 404))) {
        setMemberOverride(null)
        if (!joining) window.dispatchEvent(new Event(COMMUNITY_MEMBERSHIP_CHANGED_EVENT))
        if (joinFocus) joinFocus.refresh(refresh)
        else refresh()
        showMembershipRejection(err, t, joining)
        return
      }
      onError(err, {
        fallback: joining
          ? t('extracted.actions.failedToJoinCommunityPleaseTry_d80949e8')
          : t('extracted.actions.failedToLeaveCommunityPleaseTry_a4565db9'),
      })
    } finally {
      setSaving(false)
    }
  }

  if (isMember && membership?.role === 'owner') {
    return (
      <Button
        asChild
        size='touchSm'
        variant='outline'
      >
        <Link
          href={createCommunityPathname(communitySlug, '/members')}
          data-pw='join-button-transfer-ownership'
          prefetch={false}
        >
          {t('extracted.communities.joinButton.transferOwnership_f49cda3a')}
        </Link>
      </Button>
    )
  }

  if (isMember) {
    return (
      <Button
        data-pw='join-button-leave'
        variant='outline'
        size='touchSm'
        loading={loading}
        disabled={!didHydrate || loading}
        onClick={() => changeMembership(false)}
      >
        {loading ? t('shared.membership.leaving') : t('shared.membership.leave')}
      </Button>
    )
  }
  return (
    <Button
      size='touchSm'
      loading={loading}
      disabled={!didHydrate || loading}
      onClick={() => changeMembership(true)}
      ref={joinFocus?.replacement}
      data-pw='community-join-button'
    >
      {loading
        ? t('shared.membership.joining')
        : t('extracted.communities.joinButton.join_fd30fe68')}
    </Button>
  )
}
