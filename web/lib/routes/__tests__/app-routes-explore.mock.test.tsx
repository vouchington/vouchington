import '@/test-helpers/i18n/mock-json-messages'
import { render, screen, within } from '@testing-library/react'
import {
  ARTICLE_LANDING_SLUGS,
  articleLandingPath,
  type ArticleLandingSlug,
} from '@ts-shared/route-classification'
import type { Metadata } from 'next'
import { describe, expect, it, vi } from 'vitest'
import ArticlesPage from '../../../app/(posts)/articles/page'
import * as communityCreatorsPage from '../../../app/(public)/explore/community-creators/page'
import * as curatorsPage from '../../../app/(public)/explore/curators/page'
import * as familiesPage from '../../../app/(public)/explore/families/page'
import * as lifelongLearnersPage from '../../../app/(public)/explore/lifelong-learners/page'
import * as podcastListenersPage from '../../../app/(public)/explore/podcast-listeners/page'
import * as developersPage from '../../../app/(public)/explore/developers/page'
import * as hackerNewsReadersPage from '../../../app/(public)/explore/hacker-news-readers/page'
import * as whyVouchaPage from '../../../app/(public)/explore/why-voucha/page'
import * as vouchaVsRedditPage from '../../../app/(public)/explore/voucha-vs-reddit/page'
import * as referralLandingPagePage from '../../../app/(public)/explore/referral-landing-page/page'
import * as creditCardChurningPage from '../../../app/(public)/explore/credit-card-churning/page'
import * as chase524RulePage from '../../../app/(public)/explore/chase-5-24-rule/page'
import * as firstRewardsCreditCardPage from '../../../app/(public)/explore/first-rewards-credit-card/page'
import * as creditCardAnnualFeePage from '../../../app/(public)/explore/credit-card-annual-fee/page'

vi.mock(import('@/components/posts/post-list-page'), async importOriginal => {
  const actual = await importOriginal()
  return {
    ...actual,
    PostListPage: (({ beforePosts }: Parameters<typeof actual.PostListPage>[0]) => (
      <section>{beforePosts}</section>
    )) as unknown as typeof actual.PostListPage,
  }
})

const ROUTES: Record<ArticleLandingSlug, { generateMetadata: () => Promise<Metadata> }> = {
  'community-creators': communityCreatorsPage,
  curators: curatorsPage,
  families: familiesPage,
  'lifelong-learners': lifelongLearnersPage,
  'podcast-listeners': podcastListenersPage,
  developers: developersPage,
  'hacker-news-readers': hackerNewsReadersPage,
  'why-voucha': whyVouchaPage,
  'voucha-vs-reddit': vouchaVsRedditPage,
  'referral-landing-page': referralLandingPagePage,
  'credit-card-churning': creditCardChurningPage,
  'chase-5-24-rule': chase524RulePage,
  'first-rewards-credit-card': firstRewardsCreditCardPage,
  'credit-card-annual-fee': creditCardAnnualFeePage,
}

describe('article landing routes', () => {
  it.each(ARTICLE_LANDING_SLUGS)('serves the %s page at its own address', async slug => {
    const metadata = await ROUTES[slug].generateMetadata()

    expect(metadata.alternates?.canonical).toBe(articleLandingPath(slug))
  })

  it('lists every landing page on the articles page', async () => {
    render(await ArticlesPage({ searchParams: Promise.resolve({}) }))

    const hrefs = within(screen.getByRole('list'))
      .getAllByRole('link')
      .map(link => link.getAttribute('href'))
    expect(hrefs).toEqual(ARTICLE_LANDING_SLUGS.map(articleLandingPath))
  })
})
