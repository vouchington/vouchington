import { chase524RuleLanding } from './article-landing-pages/chase-5-24-rule.mts'
import { communityCreatorsLanding } from './article-landing-pages/community-creators.mts'
import { creditCardAnnualFeeLanding } from './article-landing-pages/credit-card-annual-fee.mts'
import { creditCardChurningLanding } from './article-landing-pages/credit-card-churning.mts'
import { curatorsLanding } from './article-landing-pages/curators.mts'
import { developersLanding } from './article-landing-pages/developers.mts'
import { familiesLanding } from './article-landing-pages/families.mts'
import { firstRewardsCreditCardLanding } from './article-landing-pages/first-rewards-credit-card.mts'
import { hackerNewsReadersLanding } from './article-landing-pages/hacker-news-readers.mts'
import { lifelongLearnersLanding } from './article-landing-pages/lifelong-learners.mts'
import { podcastListenersLanding } from './article-landing-pages/podcast-listeners.mts'
import { referralLandingPageLanding } from './article-landing-pages/referral-landing-page.mts'
import { vouchaVsRedditLanding } from './article-landing-pages/voucha-vs-reddit.mts'
import { whyVouchaLanding } from './article-landing-pages/why-voucha.mts'
import type { ArticleLandingDefinition } from './article-landing-copy.mts'

/** Every article landing. Import one page's module instead in web routes, which inline their copy. */
const ARTICLE_LANDINGS: readonly ArticleLandingDefinition[] = [
  communityCreatorsLanding,
  curatorsLanding,
  familiesLanding,
  lifelongLearnersLanding,
  podcastListenersLanding,
  developersLanding,
  hackerNewsReadersLanding,
  whyVouchaLanding,
  vouchaVsRedditLanding,
  referralLandingPageLanding,
  creditCardChurningLanding,
  chase524RuleLanding,
  firstRewardsCreditCardLanding,
  creditCardAnnualFeeLanding,
]

export function findArticleLanding(slug: string): ArticleLandingDefinition | undefined {
  return ARTICLE_LANDINGS.find(landing => landing.slug === slug)
}
