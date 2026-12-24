import Link from 'next/link'
import { Button } from '@/components/ui/button'
import { getTranslations } from '@/lib/i18n/get-translations'

export async function LandingPageAnalyticsMembershipRequired() {
  const t = await getTranslations()
  return (
    <div
      className='mx-auto max-w-3xl space-y-4'
      data-pw='landing-page-analytics-membership-required'
    >
      <h1 className='text-2xl font-bold'>
        {t('extracted.admin.landingPageAnalyticsCard.landingPageAnalytics_3114eb92')}
      </h1>
      <p className='text-muted-foreground'>
        {t(
          'extracted.my.landingPageAnalyticsMembershipRequired.landingPageAnalyticsNeedsAPlusOrProMembership_a255d401',
        )}
      </p>
      <Button asChild>
        <Link
          href='/plans'
          prefetch={false}
          data-pw='landing-page-analytics-view-plans'
        >
          {t('extracted.tags.tagLimitCta.viewPlans_a72e2bd3')}
        </Link>
      </Button>
    </div>
  )
}
