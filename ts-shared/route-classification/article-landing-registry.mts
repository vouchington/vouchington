import { aiLanding } from './article-landing-pages/ai.mts'
import { chase524RuleLanding } from './article-landing-pages/chase-5-24-rule.mts'
import { communitiesLanding } from './article-landing-pages/communities.mts'
import { creditCardAnnualFeeLanding } from './article-landing-pages/credit-card-annual-fee.mts'
import { creditCardChurningLanding } from './article-landing-pages/credit-card-churning.mts'
import { firstRewardsCreditCardLanding } from './article-landing-pages/first-rewards-credit-card.mts'
import { homeAndFamilyLanding } from './article-landing-pages/home-and-family.mts'
import { learningLanding } from './article-landing-pages/learning.mts'
import { podcastsLanding } from './article-landing-pages/podcasts.mts'
import { referralLinksLanding } from './article-landing-pages/referral-links.mts'
import { softwareEngineeringLanding } from './article-landing-pages/software-engineering.mts'
import { vouchingtonLanding } from './article-landing-pages/vouchington.mts'
import type { ArticleLandingDefinition } from './article-landing-copy.mts'

/** Every topic landing. Import one page's module instead in web routes, which inline their copy. */
const ARTICLE_LANDINGS: readonly ArticleLandingDefinition[] = [
  vouchingtonLanding,
  communitiesLanding,
  referralLinksLanding,
  softwareEngineeringLanding,
  aiLanding,
  podcastsLanding,
  learningLanding,
  homeAndFamilyLanding,
  creditCardChurningLanding,
  chase524RuleLanding,
  firstRewardsCreditCardLanding,
  creditCardAnnualFeeLanding,
]

export function findArticleLanding(slug: string): ArticleLandingDefinition | undefined {
  return ARTICLE_LANDINGS.find(landing => landing.slug === slug)
}
