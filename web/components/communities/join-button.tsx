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
import { useTranslations } from '@/lib/i18n/use-translations'

interface JoinButtonProps {
  communitySlug: string
  visibility: CommunityVisibility
  membership?: CommunityMember | null
  hasPendingApplication?: boolean
  hasActiveBan?: boolean
}

export default function JoinButton({
  communitySlug,
  visibility,
  membership,
  hasPendingApplication,
  hasActiveBan,
}: JoinButtonProps) {
  const t = useTranslations()
  const { refresh } = useRouter()
  const pathname = usePathname()
  const { currentUser } = useAuth()
  const [loading, setLoading] = useState(false)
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
      <Button
        size='touchSm'
        variant='outline'
        disabled
        data-pw='join-button-application-pending'
      >
        {t('extracted.communities.joinButton.applicationPending_07bf3b11')}
      </Button>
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
          href={createCommunityPathname(communitySlug, '/apply')}
          data-pw='join-button-apply-to-join'
          prefetch={false}
        >
          {t('extracted.communities.joinButton.applyToJoin_8e81ad87')}
        </Link>
      </Button>
    )
  }

  async function handleJoin() {
    setLoading(true)
    try {
      await joinCommunity(communitySlug)
      setMemberOverride(true)
      window.dispatchEvent(new Event(COMMUNITY_MEMBERSHIP_CHANGED_EVENT))
      refresh()
    } catch (err) {
      if (err instanceof ApiError && (err.status === 403 || err.status === 409)) {
        refresh()
        onError(err, { fallback: t('shared.membership.joinUnavailable'), useServerMessage: false })
        return
      }
      onError(err, { fallback: t('extracted.actions.failedToJoinCommunityPleaseTry_d80949e8') })
    } finally {
      setLoading(false)
    }
  }

  async function handleLeave() {
    setLoading(true)
    try {
      await leaveCommunity(communitySlug)
      setMemberOverride(false)
      window.dispatchEvent(new Event(COMMUNITY_MEMBERSHIP_CHANGED_EVENT))
      refresh()
    } catch (err) {
      onError(err, { fallback: t('extracted.actions.failedToLeaveCommunityPleaseTry_a4565db9') })
    } finally {
      setLoading(false)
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
        disabled={loading}
        onClick={handleLeave}
      >
        {loading ? t('shared.membership.leaving') : t('shared.membership.leave')}
      </Button>
    )
  }

  return (
    <Button
      size='touchSm'
      loading={loading}
      disabled={loading}
      onClick={handleJoin}
      data-pw='community-join-button'
    >
      {loading
        ? t('shared.membership.joining')
        : t('extracted.communities.joinButton.join_fd30fe68')}
    </Button>
  )
}
