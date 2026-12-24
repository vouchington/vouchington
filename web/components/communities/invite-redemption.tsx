'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { Button } from '@/components/ui/button'
import { redeemInviteCode } from '@/lib/api/client'
import onError from '@/lib/on-error'
import { createCommunityPathname } from '@/lib/links/entity-href'
import { useTranslations } from '@/lib/i18n/use-translations'

interface InviteRedemptionProps {
  code: string
}

export function InviteRedemption({ code }: InviteRedemptionProps) {
  const t = useTranslations()
  const { push } = useRouter()
  const [loading, setLoading] = useState(false)
  const [redeemed, setRedeemed] = useState(false)

  async function handleRedeem() {
    setLoading(true)
    try {
      const result = await redeemInviteCode(code)
      setRedeemed(true)
      push(createCommunityPathname(result.community_invite.community_id))
    } catch (err: unknown) {
      onError(err, { fallback: t('extracted.actions.failedToRedeemInvitePleaseTry_64a0e808') })
    } finally {
      setLoading(false)
    }
  }

  if (redeemed) {
    return (
      <div className='rounded-md border bg-card p-4 text-center'>
        <h1 className='text-xl font-semibold'>
          {t('extracted.communities.inviteRedemption.joiningCommunity_dfab6534')}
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
        {t('extracted.communities.inviteRedemption.youHaveBeenInvitedToJoin_6562fdfe')}
      </p>
      <Button
        data-pw='invite-redemption-redeem'
        onClick={handleRedeem}
        loading={loading}
        disabled={loading}
        size='lg'
      >
        {loading ? t('shared.membership.joining') : t('shared.membership.acceptInvite')}
      </Button>
    </div>
  )
}
