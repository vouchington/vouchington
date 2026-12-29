import type { Metadata } from 'next'
import Link from 'next/link'
import { redirect } from 'next/navigation'
import { AnonymousStructuredDataScript } from '@/components/seo/anonymous-structured-data-script'
import { TrendingFeeds } from '@/components/home/trending-feeds'
import { PlatformStatsBar } from '@/components/home/platform-stats-bar'
import { VouchaPillars } from '@/components/home/trust-explainer'
import { TrendingTopicsPreview } from '@/components/home/trending-topics-preview'
import { getCurrentUser } from '@/lib/auth/get-current-user'
import { getRssFeeds } from '@/lib/api/server/rss-feeds'
import { getPlatformStats } from '@/lib/api/server/platform-stats'
import { getTrendingTopics } from '@/lib/api/server/trending-topics'
import { createPageMetadata } from '@/lib/seo/metadata'
import { createOrganizationSchema, createWebSiteSchema } from '@/lib/seo/structured-data'
import { Button } from '@/components/ui/button'
import { DiscoveryAsides } from '@/components/asides/discovery-asides'
import { PageWithAside } from '@/components/page-with-aside'
import { SocialMechanics } from '@/components/home/social-mechanics'
import { TopCommunities } from '@/components/home/top-communities'
import { TopReferralPrograms } from '@/components/home/top-referral-programs'
import { getTrendingCommunities } from '@/lib/api/server/trending-communities'
import { getTrendingReferralPrograms } from '@/lib/api/server/trending-referral-programs'
import { getResolvedUiLocale } from '@/lib/i18n/get-resolved-ui-locale'
import { getTranslations } from '@/lib/i18n/get-translations'
import {
  projectPlatformStats,
  projectTopCommunities,
  projectTopReferralPrograms,
  projectTrendingFeeds,
  projectTrendingTopics,
} from '@/lib/view-models/homepage-view-models'
import { HomePageCta } from './home-page-cta'

export const dynamic = 'force-dynamic'

export async function generateMetadata(): Promise<Metadata> {
  const [t, locale] = await Promise.all([getTranslations(), getResolvedUiLocale()])
  return createPageMetadata({
    title: t('shared.pages.titles.home'),
    description: t('shared.pages.descriptions.home'),
    path: '/',
    contentLanguage: locale,
  })
}

// A missing sidecar can drop a row during projection without rejecting the read.
function preview<T>(results: readonly unknown[], rows: T[] | null) {
  return { rows, complete: rows?.length === results.length }
}

export default async function Home() {
  const currentUser = await getCurrentUser()
  if (currentUser !== null) {
    redirect('/feed/news')
  }

  const trendingFeedsPromise = getRssFeeds({
    searchParams: { sort: 'trending', time_range: 'week', limit: 10 },
  })
  const platformStatsPromise = getPlatformStats().then(projectPlatformStats)
  const trendingTopicsPromise = getTrendingTopics({
    searchParams: { limit: 6, time_range: 'week' },
  }).then(data => preview(data.results, projectTrendingTopics(data)))
  const trendingCommunitiesPromise = getTrendingCommunities({
    searchParams: { limit: 5, sort: 'discovery' },
  }).then(data => preview(data.results, projectTopCommunities(data)))
  const trendingReferralProgramsPromise = getTrendingReferralPrograms({
    searchParams: { limit: 5 },
  }).then(data => preview(data.results, projectTopReferralPrograms(data)))
  const [t, uiLocale, trendingFeeds, stats, topics, communities, programs] = await Promise.all([
    getTranslations(),
    getResolvedUiLocale(),
    trendingFeedsPromise.catch(() => null),
    platformStatsPromise.catch(() => null),
    trendingTopicsPromise.catch(() => null),
    trendingCommunitiesPromise.catch(() => null),
    trendingReferralProgramsPromise.catch(() => null),
  ])
  const feeds = projectTrendingFeeds(trendingFeeds, t)

  return (
    <PageWithAside
      aside={<DiscoveryAsides home />}
      showFooter={false}
    >
      <div
        className='space-y-8 py-8'
        data-pw='localization-smoke-home-page'
        data-voucha-home={
          feeds && stats && topics?.complete && communities?.complete && programs?.complete
            ? 'ready'
            : undefined
        }
      >
        <AnonymousStructuredDataScript data={createOrganizationSchema()} />
        <AnonymousStructuredDataScript data={createWebSiteSchema()} />
        <div className='space-y-4'>
          <h1
            data-pw='landing-hero-heading'
            className='text-4xl font-bold tracking-tight sm:text-5xl'
          >
            {t('extracted.app.page.theSocialTrustNetwork_998258fc')}
          </h1>
          <p
            data-pw='landing-hero-description'
            className='max-w-2xl text-lg text-muted-foreground'
          >
            {t('extracted.app.page.newsPodcastsVideosReviewsAndReferral_48f6dc67')}
          </p>
          <Button asChild>
            <Link
              data-pw='landing-hero-get-started'
              href='/login'
              prefetch={false}
            >
              {t('extracted.app.page.getStartedForFree_6b2179bf')}
            </Link>
          </Button>
        </div>
        <PlatformStatsBar
          data={stats}
          t={t}
          uiLocale={uiLocale}
        />
        <VouchaPillars t={t} />
        <SocialMechanics t={t} />
        <section>
          <h2 className='text-2xl font-bold'>{t('extracted.app.page.trendingTopics_e84e730e')}</h2>
          <p className='mt-1 text-muted-foreground'>
            {t('extracted.app.page.whatYourCommunityIsDiggingInto_b458bef1')}
          </p>
          <div className='mt-4'>
            <TrendingTopicsPreview
              data={topics?.rows ?? null}
              t={t}
              uiLocale={uiLocale}
            />
          </div>
        </section>
        <section>
          <h2 className='text-2xl font-bold'>{t('extracted.app.page.trendingSources_4ef19a66')}</h2>
          <p className='mt-1 text-muted-foreground'>
            {t('extracted.app.page.theSourcesPeopleAreFollowingAnd_2887de61')}
          </p>
          <div className='mt-4'>
            {feeds === null ? (
              <p className='text-sm text-muted-foreground'>
                {t('extracted.app.page.unableToLoadTrendingFeeds_699d177f')}
              </p>
            ) : (
              <TrendingFeeds
                data={feeds}
                t={t}
              />
            )}
          </div>
        </section>
        <section>
          <h2 className='text-2xl font-bold'>{t('extracted.app.page.topCommunities_064679ea')}</h2>
          <p className='mt-1 text-muted-foreground'>
            {t('extracted.app.page.communitiesToExploreOnVoucha_fa8c3df5')}
          </p>
          <div className='mt-4'>
            <TopCommunities
              data={communities?.rows ?? null}
              t={t}
            />
          </div>
        </section>
        <section>
          <h2 className='text-2xl font-bold'>
            {t('extracted.app.page.topReferralPrograms_80b01b34')}
          </h2>
          <p className='mt-1 text-muted-foreground'>
            {t('extracted.app.page.popularReferralPrograms_28f4eb56')}
          </p>
          <div className='mt-4'>
            <TopReferralPrograms
              data={programs?.rows ?? null}
              t={t}
            />
          </div>
        </section>
        <HomePageCta t={t} />
      </div>
    </PageWithAside>
  )
}
