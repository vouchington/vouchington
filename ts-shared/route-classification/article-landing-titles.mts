import type { ArticleLandingSlug } from './article-landings.mts'

export const ARTICLE_LANDING_TITLE_KEYS = {
  vouchington: 'shared.articleLanding.vouchington.title',
  communities: 'shared.articleLanding.communities.title',
  'referral-links': 'shared.articleLanding.referralLinks.title',
  'software-engineering': 'shared.articleLanding.softwareEngineering.title',
  ai: 'shared.articleLanding.ai.title',
  podcasts: 'shared.articleLanding.podcasts.title',
  learning: 'shared.articleLanding.learning.title',
  'home-and-family': 'shared.articleLanding.homeAndFamily.title',
  'credit-card-churning': 'shared.articleLanding.creditCardChurning.title',
  'chase-5-24-rule': 'shared.articleLanding.chase524Rule.title',
  'first-rewards-credit-card': 'shared.articleLanding.firstRewardsCreditCard.title',
  'credit-card-annual-fee': 'shared.articleLanding.creditCardAnnualFee.title',
} as const satisfies Record<ArticleLandingSlug, string>
