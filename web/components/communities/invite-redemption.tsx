'use client'

import { ApiError } from '@vouchington/api-client'
import { focusIfLost } from '@/lib/focus/focus-if-lost'
import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { Button } from '@/components/ui/button'
import { decideCommunityInvite, redeemInviteCode } from '@/lib/api/client'
import onError from '@/lib/on-error'
import { createCommunityPathname } from '@/lib/links/entity-href'
import { useTranslations } from '@/lib/i18n/use-translations'

interface InviteRedemptionProps {
  code: string
  communityName?: string | null
  previewFailed?: boolean
}

export function InviteRedemption({ code, communityName, previewFailed }: InviteRedemptionProps) {
  const invitationId = code.startsWith('id-') ? code.slice(3) : null
  const t = useTranslations()
  const { push, refresh } = useRouter()
  const [pending, setPending] = useState<'accept' | 'decline' | null>(null)
  const [unavailableId, setUnavailableId] = useState<string | null>(null)
  const [completed, setCompleted] = useState<'accept' | 'decline' | null>(null)

  async function handleRedeem(decision: 'accept' | 'decline') {
    setPending(decision)
    try {
      const communityId = invitationId
        ? (await decideCommunityInvite(invitationId, decision)).community_id
        : (await redeemInviteCode(code)).community_invite.community_id
      setCompleted(decision)
      push(communityId ? createCommunityPathname(communityId) : '/my/notifications')
    } catch (err: unknown) {
      if (invitationId && err instanceof ApiError && err.status === 404) {
        setUnavailableId(invitationId)
        return
      }
      onError(err, {
        fallback:
          decision === 'decline'
            ? t('extracted.communities.invitation.declineFailed')
            : t('extracted.actions.failedToRedeemInvitePleaseTry_64a0e808'),
      })
    } finally {
      setPending(null)
    }
  }

  if (invitationId && unavailableId === invitationId) {
    return (
      <h1
        ref={focusIfLost}
        tabIndex={-1}
        className='rounded-md border bg-card p-4 text-center text-xl font-semibold'
      >
        {t('shared.membership.invitationUnavailable')}
      </h1>
    )
  }

  if (previewFailed) {
    return (
      <div className='rounded-md border bg-card p-4 text-center space-y-4'>
        <h1 className='text-xl font-semibold'>
          {t('extracted.communities.invitation.loadFailed')}
        </h1>
        <Button onClick={() => refresh()}>{t('extracted.app.error.tryAgain_d8b8392e')}</Button>
      </div>
    )
  }

  if (completed) {
    return (
      <div className='rounded-md border bg-card p-4 text-center'>
        <h1 className='text-xl font-semibold'>
          {completed === 'decline'
            ? t('extracted.communities.inviteItem.declined_dce083a2')
            : t('extracted.communities.inviteRedemption.joiningCommunity_dfab6534')}
        </h1>
      </div>
    )
  }

  return (
    <div className='rounded-md border bg-card p-4 text-center space-y-4'>
      <h1 className='text-2xl font-bold'>
        {t('extracted.communities.inviteRedemption.youVeBeenInvited_ac8e57b9')}
      </h1>
      <p className='text-muted-foreground'>
        {communityName
          ? t('extracted.communities.invitation.join', { community: communityName })
          : t('extracted.communities.inviteRedemption.youHaveBeenInvitedToJoin_6562fdfe')}
      </p>
      <Button
        data-pw='invite-redemption-redeem'
        onClick={() => handleRedeem('accept')}
        loading={pending === 'accept'}
        disabled={pending !== null}
        size='lg'
      >
        {pending === 'accept'
          ? t('shared.membership.joining')
          : t('shared.membership.acceptInvite')}
      </Button>
      {invitationId && (
        <Button
          variant='outline'
          loading={pending === 'decline'}
          disabled={pending !== null}
          onClick={() => handleRedeem('decline')}
        >
          {t('settings.householdInvitations.decline')}
        </Button>
      )}
    </div>
  )
}
