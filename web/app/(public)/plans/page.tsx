export const dynamic = 'force-dynamic'

import type { Metadata } from 'next'
import { getPlans, getMembership } from '@/lib/api/server'
import { getCurrentUser } from '@/lib/auth/get-current-user'
import { AboutVouchaAside } from '@/components/asides/about-voucha-aside'
import { createPageMetadata } from '@/lib/seo/metadata'
import { PageWithAside } from '@/components/page-with-aside'
import { PlanCards } from '@/components/memberships/plan-cards'
import { PlanComparisonTable } from '@/components/memberships/plan-comparison-table'
import { PlanFAQ } from '@/components/memberships/plan-faq'
import { builtMembershipBenefitCatalog } from '@/components/memberships/membership-benefit-catalog'
import type { SubscriptionMembership } from '@/types/api-responses'
import { getTranslations } from '@/lib/i18n/get-translations'
import { getResolvedUiLocale } from '@/lib/i18n/get-resolved-ui-locale'
import { groupStripeMembershipProducts, toUiMembership } from '@/lib/memberships/catalog'

export async function generateMetadata(): Promise<Metadata> {
  const [t, locale] = await Promise.all([getTranslations(), getResolvedUiLocale()])
  return createPageMetadata({
    title: t('extracted.plans.page.plans_dfe8b2f0'),
    description: t('shared.pages.descriptions.plans'),
    path: '/plans',
    contentLanguage: locale,
  })
}

export default async function PlansPage() {
  const viewer = getCurrentUser()
  const [t, currentUser, plansResult, membershipResult, locale] = await Promise.all([
    getTranslations(),
    viewer,
    getPlans().catch(() => null),
    viewer.then(user => (user ? getMembership().catch(() => null) : null)),
    getResolvedUiLocale(),
  ])
  const plans = groupStripeMembershipProducts(plansResult?.products ?? [])
  const benefitCatalog = plansResult ? plansResult.benefit_catalog : builtMembershipBenefitCatalog
  const membership: SubscriptionMembership | null | undefined = currentUser
    ? membershipResult?.membership
      ? toUiMembership(
          membershipResult.membership,
          plansResult?.products ?? [],
          membershipResult.management,
        )
      : null
    : undefined

  return (
    <PageWithAside
      aside={AboutVouchaAside}
      showFooter={false}
    >
      <div className='mx-auto max-w-4xl py-6'>
        <h1
          className='mb-2 text-3xl font-bold'
          data-pw='plans-page-heading'
        >
          {t('extracted.plans.page.plans_dfe8b2f0')}
        </h1>
        <p className='mb-8 text-muted-foreground'>
          {t('extracted.plans.page.freeToJoinAndExploreGo_8729d09a')}
        </p>
        <PlanCards
          benefitCatalog={benefitCatalog}
          plans={plans}
          membership={membership}
        />
        <div className='mt-12 space-y-10'>
          <PlanComparisonTable
            benefitCatalog={benefitCatalog}
            locale={locale}
            plans={plans}
            t={t}
          />
          <PlanFAQ t={t} />
        </div>
      </div>
    </PageWithAside>
  )
}
