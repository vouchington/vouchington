import type { ArticleLandingSlug } from './article-landings.mts'
import type { ExperienceLandingSlug } from './experience-landings.mts'

// Not typed from `explore-index.mts`: importing it would add every page description to the copy that
// each web page loads.
type LandingPath = '/explore' | `/explore/${ArticleLandingSlug | ExperienceLandingSlug}`

/**
 * English landing page titles for `/llms.txt`, which the Worker serves without the copy catalog. A test
 * keeps them equal to the catalog.
 */
export const LANDING_TITLES_EN: Record<LandingPath, string> = {
  '/explore': 'Explore',
  '/explore/vouchington': 'Why Vouchington',
  '/explore/communities': 'Communities',
  '/explore/referral-links': 'Referral links',
  '/explore/software-engineering': 'Software engineering',
  '/explore/ai': 'AI tools',
  '/explore/podcasts': 'Podcasts',
  '/explore/learning': 'Learning',
  '/explore/home-and-family': 'Home and family',
  '/explore/credit-cards': 'Credit card experiences',
  '/explore/credit-card-data-points': 'Credit card data points',
  '/explore/credit-card-reconsideration': 'Credit card reconsideration calls',
  '/explore/first-rewards-credit-card': 'How to choose your first rewards credit card',
  '/explore/credit-card-annual-fee': 'Is a credit card annual fee worth it?',
  '/explore/credit-card-churning': 'What is credit card churning?',
  '/explore/chase-5-24-rule': 'The Chase 5/24 rule',
  '/explore/bank-accounts': 'Bank account experiences',
  '/explore/bank-bonus-data-points': 'Bank bonus data points',
  '/explore/citizenship-visas': 'Citizenship and visa experiences',
  '/explore/visa-processing-times': 'Visa processing times from applicants',
  '/explore/employers': 'Employer experiences',
  '/explore/universities': 'University experiences',
  '/explore/airline-loyalty': 'Airline loyalty experiences',
  '/explore/property-management': 'Property management experiences',
}
