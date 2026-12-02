'use client'

import Link from 'next/link'
import { Lock } from 'lucide-react'
import { Card, CardHeader, CardTitle, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { useTranslations } from '@/lib/i18n/use-translations'
import type { ContributionStatusResponseBody } from '@/types/api-responses/urls-onboarding-and-trends'
import { useRouter } from 'next/navigation'
import { useEmailVerificationRecovery } from '@/lib/email-verification-recovery-context'
import { useUiLocale } from '@/lib/i18n/ui-locale-context'
import {
  getContributionLimitSentence,
  getContributionRetryMessage,
  joinContributionSentences,
} from '@/lib/api/contribution-limit-message'

interface ContributionGatedCtaProps {
  status: ContributionStatusResponseBody['contribution_status']
  admission?: ContributionStatusResponseBody['admission']
  actionNoun?: string
  /** Server-computed permission for offering plan upgrades to lift the gate or limit. */
  canUpgrade: ContributionStatusResponseBody['can_upgrade']
  /** Seconds until the gate lifts, computed on the server so the text is stable across hydration. */
  waitSeconds?: number | null
}

interface CtaConfig {
  title: string
  description: string
  primaryLabel?: string
  primaryHref?: string
  secondaryLabel?: string
  secondaryHref?: string
}

function getCtaConfig(
  status: ContributionStatusResponseBody['contribution_status'],
  admission: ContributionStatusResponseBody['admission'] | undefined,
  actionNoun: string,
  t: ReturnType<typeof useTranslations>,
  context: { locale: string; canUpgrade: boolean; waitSeconds: number | null },
): CtaConfig {
  const retry = getContributionRetryMessage(t, context.locale, context.waitSeconds)
  const viewPlansAction = context.canUpgrade
    ? {
        primaryLabel: t('extracted.posts.contributionGatedCta.viewPlans_a72e2bd3'),
        primaryHref: '/plans',
      }
    : {}

  if (status.reason === 'account_too_new') {
    const intro = t('extracted.posts.contributionGatedCta.newAccountsHaveA7Day_36a2d008', {
      actionNoun,
    })
    return {
      title: t('extracted.posts.contributionGatedCta.almostThereJustAShortWait_3a01a0c2'),
      description: context.waitSeconds === null ? intro : joinContributionSentences(intro, retry),
      ...viewPlansAction,
    }
  }

  if (status.reason === 'email_verification_required') {
    return {
      title: t('extracted.posts.contributionGatedCta.verifyYourEmailToActionnoun_9236694f', {
        actionNoun,
      }),
      description: t(
        'extracted.posts.contributionGatedCta.aVerifiedEmailAddressIsRequired_59d11183',
        { actionNoun },
      ),
      primaryLabel: t('extracted.posts.contributionGatedCta.verifyEmail_e89a77e7'),
      primaryHref: '/my/identity',
      ...(context.canUpgrade
        ? {
            secondaryLabel: t(
              'extracted.posts.contributionGatedCta.orUpgradeToSkipVerification_cb48ef3c',
            ),
            secondaryHref: '/plans',
          }
        : {}),
    }
  }

  if (admission && !admission.allowed) {
    return {
      title: t('extracted.posts.contributionGatedCta.youCanTActionnounRightNow_736d6ea7', {
        actionNoun,
      }),
      description: getContributionLimitSentence(t, context.locale, 'post', context.waitSeconds),
      ...viewPlansAction,
    }
  }

  return {
    title: t('extracted.posts.contributionGatedCta.youCanTActionnounRightNow_736d6ea7', {
      actionNoun,
    }),
    description: t('extracted.posts.contributionGatedCta.yourAccountIsCurrentlyUnableTo_fdc47ef8', {
      actionNoun,
    }),
    ...viewPlansAction,
  }
}

export function ContributionGatedCta({
  status,
  admission,
  actionNoun,
  canUpgrade,
  waitSeconds = null,
}: ContributionGatedCtaProps) {
  const t = useTranslations()
  const locale = useUiLocale()
  const router = useRouter()
  const emailRecovery = useEmailVerificationRecovery()
  const resolvedActionNoun = actionNoun ?? t('extracted.posts.contributionGatedCta.post_72231043')
  const config = getCtaConfig(status, admission, resolvedActionNoun, t, {
    locale,
    canUpgrade,
    waitSeconds,
  })
  const hasActions =
    status.reason === 'email_verification_required' ||
    Boolean(config.primaryHref && config.primaryLabel) ||
    Boolean(config.secondaryHref)

  return (
    <Card
      className='p-0'
      data-pw='contribution-gated-cta'
    >
      <CardHeader>
        <div className='flex items-center gap-2'>
          <Lock className='h-4 w-4 text-muted-foreground' />
          <CardTitle className='text-base'>{config.title}</CardTitle>
        </div>
      </CardHeader>
      <CardContent className='space-y-4'>
        <p
          className='text-sm text-muted-foreground'
          data-pw='contribution-gated-cta-description'
        >
          {config.description}
        </p>
        {hasActions && (
          <div className='flex flex-col gap-2'>
            {status.reason === 'email_verification_required' ? (
              <Button
                data-pw='contribution-gated-cta-email-recovery'
                onClick={() =>
                  emailRecovery?.openEmailVerificationRecovery({
                    onVerified: () => router.refresh(),
                  })
                }
              >
                {config.primaryLabel}
              </Button>
            ) : config.primaryHref && config.primaryLabel ? (
              <Button
                asChild
                data-pw='contribution-gated-cta-primary'
              >
                <Link
                  href={config.primaryHref}
                  prefetch={false}
                >
                  {config.primaryLabel}
                </Link>
              </Button>
            ) : null}
            {config.secondaryHref && (
              <Link
                href={config.secondaryHref}
                prefetch={false}
                className='text-center text-sm text-muted-foreground underline-offset-4 hover:underline'
                data-pw='contribution-gated-cta-secondary'
              >
                {config.secondaryLabel}
              </Link>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  )
}
