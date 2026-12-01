'use client'

import { usePathname } from 'next/navigation'

import { DismissibleCtaAside } from '@/components/asides/dismissible-cta-aside'
import { useTranslations } from '@/lib/i18n/use-translations'

const MODERATION_TRANSPARENCY_PATH = '/moderation-transparency'

export function UpgradeMembershipAsideContent({
  dismissKey = 'aside-upgrade-membership',
  'data-pw': dataPw = 'upgrade-membership-aside-content',
}: {
  dismissKey?: string
  'data-pw'?: string
}) {
  const t = useTranslations()
  const pathname = usePathname()
  // The transparency page's own plan gate already carries the View plans call-to-action.
  if (pathname === MODERATION_TRANSPARENCY_PATH) return null
  return (
    <DismissibleCtaAside
      dismissKey={dismissKey}
      data-pw={dataPw}
      title={t('extracted.asides.upgradeMembershipAsideContent.upgradeToPlus_caf72e78')}
      description={t(
        'extracted.asides.upgradeMembershipAsideContent.removeWaitingPeriodsIncreaseContributionLimits_bafef1eb',
      )}
      href='/plans'
      actionLabel={t('extracted.asides.upgradeMembershipAsideContent.viewPlans_a72e2bd3')}
    />
  )
}
