'use client'

import Link from 'next/link'
import { Button } from '@/components/ui/button'
import { HoverCard, HoverCardContent, HoverCardTrigger } from '@/components/ui/hover-card'
import { domainHref } from '@/lib/links/entity-href'
import { type TrustTier, getTrustTier } from '@ts-shared/utils/trust-tier'
import { useTranslations } from '@/lib/i18n/use-translations'

const trustColors: Record<TrustTier, string> = {
  trusted: 'text-emerald-700 dark:text-emerald-400',
  neutral: 'text-amber-700 dark:text-amber-400',
  distrusted: 'text-rose-700 dark:text-rose-400',
  unrated: 'text-muted-foreground',
}

function getTrustColor(tier: TrustTier): string {
  return trustColors[tier]
}

function getTrustLabel(tier: TrustTier, t: ReturnType<typeof useTranslations>): string {
  switch (tier) {
    case 'trusted': {
      return t('shared.trustTier.trusted')
    }
    case 'neutral': {
      return t('extracted.votes.semanticVote.neutral')
    }
    case 'distrusted': {
      return t('shared.trustTier.distrusted')
    }
    case 'unrated': {
      return t('extracted.sources.sourceListItemMeta.unrated_c29bb93b')
    }
  }
}

function getTrustTooltip(tier: TrustTier, t: ReturnType<typeof useTranslations>): string {
  switch (tier) {
    case 'trusted': {
      return t('extracted.domains.domainTrustBadge.trusted3NetVotesAnd5PositiveVotes_48d9392f')
    }
    case 'neutral': {
      return t(
        'extracted.domains.domainTrustBadge.neutralBetweenTrustedAndDistrustedThresholds_10b02a39',
      )
    }
    case 'distrusted': {
      return t('extracted.domains.domainTrustBadge.distrusted3OrFewerNetVotes_d8aa8135')
    }
    case 'unrated': {
      return t('extracted.domains.domainTrustBadge.unratedNoVotesYet_3213d916')
    }
  }
}

const trustBgColors: Record<TrustTier, string> = {
  trusted: 'bg-emerald-100 dark:bg-emerald-950',
  neutral: 'bg-amber-100 dark:bg-amber-950',
  distrusted: 'bg-rose-100 dark:bg-rose-950',
  unrated: 'bg-muted',
}

function getTrustBgColor(tier: TrustTier): string {
  return trustBgColors[tier]
}

interface DomainTrustBadgeProps {
  scoreNet: number
  countUp: number
  countDown: number
  hostname?: string
  size?: 'sm' | 'xs'
  href?: string
}

export function DomainTrustBadge({
  scoreNet,
  countUp,
  countDown,
  hostname,
  size = 'sm',
  href,
}: DomainTrustBadgeProps) {
  const t = useTranslations()
  const tier = getTrustTier(scoreNet, countUp, countDown)
  const color = getTrustColor(tier)
  const bgColor = getTrustBgColor(tier)
  const label = getTrustLabel(tier, t)
  const dotSize = size === 'xs' ? 'h-1.5 w-1.5' : 'h-2 w-2'
  const textSize = size === 'xs' ? 'text-xs' : 'text-sm'
  const dotColorMap = {
    trusted: 'bg-emerald-700 dark:bg-emerald-400',
    neutral: 'bg-amber-700 dark:bg-amber-400',
    distrusted: 'bg-rose-700 dark:bg-rose-400',
    unrated: 'bg-muted-foreground',
  } as const
  const dotColor = dotColorMap[tier]

  const badge = (
    <span
      className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 ${bgColor} ${textSize}`}
      title={getTrustTooltip(tier, t)}
    >
      <span className={`inline-block rounded-full ${dotSize} ${dotColor}`} />
      <span className={color}>{label}</span>
    </span>
  )

  const badgeHref = href ?? (hostname ? domainHref(hostname) : null)

  const trigger = badgeHref ? (
    <HoverCardTrigger asChild>
      <Link
        href={badgeHref}
        prefetch={false}
        className='inline-flex min-h-6 items-center hover:opacity-80'
      >
        {badge}
      </Link>
    </HoverCardTrigger>
  ) : (
    <HoverCardTrigger asChild>
      <Button
        data-pw='domain-trust-badge-show-details'
        variant='ghost'
        type='button'
        className='h-auto p-0 cursor-default'
        aria-label={t('extracted.domains.domainTrustBadge.labelTrustBadge_63af7352', { label })}
      >
        {badge}
      </Button>
    </HoverCardTrigger>
  )

  return (
    <HoverCard>
      {trigger}
      <HoverCardContent className='w-64'>
        <div className='text-sm'>
          <p className='font-semibold'>
            {t('extracted.domains.domainTrustBadge.labelDomain_d2ea6faa', { label })}
          </p>
          <p>{t('extracted.votes.semanticVote.positiveVotes', { count: countUp })}</p>
          <p>{t('extracted.votes.semanticVote.negativeVotes', { count: countDown })}</p>
          <p className='text-muted-foreground'>
            {t('extracted.domains.domainTrustBadge.totalvotesTotalVotes_d4499ddd', {
              totalVotes: countUp + countDown,
            })}
          </p>
          <p className='mt-2 text-xs text-muted-foreground'>
            {t('extracted.domains.domainTrustBadge.trustIsBasedOnCommunityVotes_694635e9')}
          </p>
        </div>
      </HoverCardContent>
    </HoverCard>
  )
}
