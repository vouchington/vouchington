'use client'

import Link from 'next/link'
import { Button } from '@/components/ui/button'
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip'
import { useLoginHref } from '@/hooks/use-login-href'
import { useTranslations } from '@/lib/i18n/use-translations'

export function SignedOutFollowLink({ inactiveLabel }: { inactiveLabel?: string }) {
  const t = useTranslations()
  const loginHref = useLoginHref('follow')
  const resolvedInactiveLabel = inactiveLabel ?? t('extracted.shared.followButton.follow_641d1ef6')
  return (
    <TooltipProvider delayDuration={0}>
      <Tooltip>
        <TooltipTrigger asChild>
          <Button
            variant='default'
            size='touchSm'
            asChild
          >
            <Link
              href={loginHref}
              prefetch={false}
              aria-label={t('extracted.shared.followButton.inactivelabelSignInToFollow_a4f126b5', {
                inactiveLabel: resolvedInactiveLabel,
              })}
              data-pw='signed-out-follow-link'
            >
              {resolvedInactiveLabel}
            </Link>
          </Button>
        </TooltipTrigger>
        <TooltipContent>
          {t('extracted.shared.followButton.signInToFollow_35dd4152')}
        </TooltipContent>
      </Tooltip>
    </TooltipProvider>
  )
}
