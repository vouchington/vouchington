import type { ArticleLandingSlug } from './article-landings.mts'

export const ARTICLE_LANDING_TITLE_KEYS = {
  'community-creators': 'shared.articleLanding.forCommunityCreators.title',
  curators: 'shared.articleLanding.forCurators.title',
  families: 'shared.articleLanding.forFamilies.title',
  'lifelong-learners': 'shared.articleLanding.forLifelongLearners.title',
  'podcast-listeners': 'shared.articleLanding.forPodcastListeners.title',
  developers: 'shared.articleLanding.forDevelopers.title',
  'hacker-news-readers': 'shared.articleLanding.forHackerNewsReaders.title',
  'why-voucha': 'shared.articleLanding.whyVoucha.title',
  'voucha-vs-reddit': 'shared.articleLanding.vouchaVsReddit.title',
  'referral-landing-page': 'shared.articleLanding.referralLandingPage.title',
  'credit-card-churning': 'shared.articleLanding.creditCardChurning.title',
  'chase-5-24-rule': 'shared.articleLanding.chase524Rule.title',
  'first-rewards-credit-card': 'shared.articleLanding.firstRewardsCreditCard.title',
  'credit-card-annual-fee': 'shared.articleLanding.creditCardAnnualFee.title',
} satisfies Record<ArticleLandingSlug, string>
