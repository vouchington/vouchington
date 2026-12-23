export const EXPLORE_INDEX_PATH = '/explore'

/** Every landing page, grouped for the `/explore` index. Strings other than `href` are catalog keys. */
export const EXPLORE_GROUPS = [
  {
    heading: 'shared.articleLanding.index.about',
    pages: [
      {
        href: '/explore/vouchington',
        title: 'shared.articleLanding.vouchington.title',
        description: 'shared.articleLanding.vouchington.description',
      },
      {
        href: '/explore/communities',
        title: 'shared.articleLanding.communities.title',
        description: 'shared.articleLanding.communities.description',
      },
      {
        href: '/explore/referral-links',
        title: 'shared.articleLanding.referralLinks.title',
        description: 'shared.articleLanding.referralLinks.description',
      },
    ],
  },
  {
    heading: 'shared.articleLanding.index.interests',
    pages: [
      {
        href: '/explore/software-engineering',
        title: 'shared.articleLanding.softwareEngineering.title',
        description: 'shared.articleLanding.softwareEngineering.description',
      },
      {
        href: '/explore/ai',
        title: 'shared.articleLanding.ai.title',
        description: 'shared.articleLanding.ai.description',
      },
      {
        href: '/explore/podcasts',
        title: 'shared.articleLanding.podcasts.title',
        description: 'shared.articleLanding.podcasts.description',
      },
      {
        href: '/explore/learning',
        title: 'shared.articleLanding.learning.title',
        description: 'shared.articleLanding.learning.description',
      },
      {
        href: '/explore/home-and-family',
        title: 'shared.articleLanding.homeAndFamily.title',
        description: 'shared.articleLanding.homeAndFamily.description',
      },
    ],
  },
  {
    heading: 'shared.articleLanding.index.money',
    pages: [
      {
        href: '/explore/credit-cards',
        title: 'shared.experienceLanding.creditCards.title',
        description: 'shared.experienceLanding.creditCards.description',
      },
      {
        href: '/explore/credit-card-data-points',
        title: 'shared.experienceLanding.creditCardDataPoints.title',
        description: 'shared.experienceLanding.creditCardDataPoints.description',
      },
      {
        href: '/explore/credit-card-reconsideration',
        title: 'shared.experienceLanding.creditCardReconsideration.title',
        description: 'shared.experienceLanding.creditCardReconsideration.description',
      },
      {
        href: '/explore/first-rewards-credit-card',
        title: 'shared.articleLanding.firstRewardsCreditCard.title',
        description: 'shared.articleLanding.firstRewardsCreditCard.description',
      },
      {
        href: '/explore/credit-card-annual-fee',
        title: 'shared.articleLanding.creditCardAnnualFee.title',
        description: 'shared.articleLanding.creditCardAnnualFee.description',
      },
      {
        href: '/explore/credit-card-churning',
        title: 'shared.articleLanding.creditCardChurning.title',
        description: 'shared.articleLanding.creditCardChurning.description',
      },
      {
        href: '/explore/chase-5-24-rule',
        title: 'shared.articleLanding.chase524Rule.title',
        description: 'shared.articleLanding.chase524Rule.description',
      },
      {
        href: '/explore/bank-accounts',
        title: 'shared.experienceLanding.bankAccounts.title',
        description: 'shared.experienceLanding.bankAccounts.description',
      },
      {
        href: '/explore/bank-bonus-data-points',
        title: 'shared.experienceLanding.bankBonusDataPoints.title',
        description: 'shared.experienceLanding.bankBonusDataPoints.description',
      },
    ],
  },
  {
    heading: 'shared.articleLanding.index.life',
    pages: [
      {
        href: '/explore/citizenship-visas',
        title: 'shared.experienceLanding.citizenshipVisas.title',
        description: 'shared.experienceLanding.citizenshipVisas.description',
      },
      {
        href: '/explore/visa-processing-times',
        title: 'shared.experienceLanding.visaProcessingTimes.title',
        description: 'shared.experienceLanding.visaProcessingTimes.description',
      },
      {
        href: '/explore/employers',
        title: 'shared.experienceLanding.employers.title',
        description: 'shared.experienceLanding.employers.description',
      },
      {
        href: '/explore/universities',
        title: 'shared.experienceLanding.universities.title',
        description: 'shared.experienceLanding.universities.description',
      },
      {
        href: '/explore/airline-loyalty',
        title: 'shared.experienceLanding.airlineLoyalty.title',
        description: 'shared.experienceLanding.airlineLoyalty.description',
      },
      {
        href: '/explore/property-management',
        title: 'shared.experienceLanding.propertyManagement.title',
        description: 'shared.experienceLanding.propertyManagement.description',
      },
    ],
  },
] as const
