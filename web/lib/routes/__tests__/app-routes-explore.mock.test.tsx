import '@/test-helpers/i18n/mock-json-messages'
import { render, screen, within } from '@testing-library/react'
import {
  ARTICLE_LANDING_SLUGS,
  articleLandingPath,
  LANDING_PATHS,
  type ArticleLandingSlug,
} from '@ts-shared/route-classification'
import type { Metadata } from 'next'
import { describe, expect, it, vi } from 'vitest'
import { defaultTranslator } from '@/test-helpers/i18n/default-translator'
import * as explorePage from '../../../app/(public)/explore/page'
import * as vouchingtonPage from '../../../app/(public)/explore/vouchington/page'
import * as communitiesPage from '../../../app/(public)/explore/communities/page'
import * as referralLinksPage from '../../../app/(public)/explore/referral-links/page'
import * as softwareEngineeringPage from '../../../app/(public)/explore/software-engineering/page'
import * as aiPage from '../../../app/(public)/explore/ai/page'
import * as podcastsPage from '../../../app/(public)/explore/podcasts/page'
import * as learningPage from '../../../app/(public)/explore/learning/page'
import * as homeAndFamilyPage from '../../../app/(public)/explore/home-and-family/page'
import * as creditCardChurningPage from '../../../app/(public)/explore/credit-card-churning/page'
import * as chase524RulePage from '../../../app/(public)/explore/chase-5-24-rule/page'
import * as firstRewardsCreditCardPage from '../../../app/(public)/explore/first-rewards-credit-card/page'
import * as creditCardAnnualFeePage from '../../../app/(public)/explore/credit-card-annual-fee/page'

vi.mock(import('@/lib/auth/get-current-user'), async importOriginal => ({
  ...(await importOriginal()),
  getCurrentUser: () => Promise.resolve(null),
}))

vi.mock(import('@/lib/i18n/use-translations'), async importOriginal => ({
  ...(await importOriginal()),
  useTranslations: () => defaultTranslator,
}))

const ROUTES: Record<ArticleLandingSlug, { generateMetadata: () => Promise<Metadata> }> = {
  vouchington: vouchingtonPage,
  communities: communitiesPage,
  'referral-links': referralLinksPage,
  'software-engineering': softwareEngineeringPage,
  ai: aiPage,
  podcasts: podcastsPage,
  learning: learningPage,
  'home-and-family': homeAndFamilyPage,
  'credit-card-churning': creditCardChurningPage,
  'chase-5-24-rule': chase524RulePage,
  'first-rewards-credit-card': firstRewardsCreditCardPage,
  'credit-card-annual-fee': creditCardAnnualFeePage,
}

describe('explore routes', () => {
  it.each(ARTICLE_LANDING_SLUGS)('serves the %s page at its own address', async slug => {
    const metadata = await ROUTES[slug].generateMetadata()

    expect(metadata.alternates?.canonical).toBe(articleLandingPath(slug))
  })

  it('links the index to every landing page', async () => {
    const metadata = await explorePage.generateMetadata()
    render(await explorePage.default())

    const hrefs = screen
      .getAllByRole('list')
      .flatMap(list => within(list).queryAllByRole('link'))
      .map(link => link.getAttribute('href'))
    expect(metadata.alternates?.canonical).toBe('/explore')
    expect(screen.getByRole('heading', { level: 1, name: 'Explore' })).toBeVisible()
    expect(hrefs).toEqual(expect.arrayContaining(LANDING_PATHS.filter(path => path !== '/explore')))
  })
})
