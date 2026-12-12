export const EXPERIENCE_GUIDE_SLUGS = [
  'credit-cards',
  'bank-accounts',
  'airline-loyalty',
  'universities',
  'employers',
  'citizenship-visas',
  'property-management',
] as const

// Only the search landing page uses community terminology. Keep it out of guide navigation.
export const CREDIT_CARD_DATA_POINTS_SLUG = 'credit-card-data-points'
const EXPERIENCE_LANDING_SLUGS = [...EXPERIENCE_GUIDE_SLUGS, CREDIT_CARD_DATA_POINTS_SLUG] as const

export type ExperienceLandingSlug = (typeof EXPERIENCE_LANDING_SLUGS)[number]

export function experienceLandingPath(
  slug: ExperienceLandingSlug,
): `/experiences/${ExperienceLandingSlug}` | '/explore/credit-card-data-points' {
  if (slug === CREDIT_CARD_DATA_POINTS_SLUG) return `/explore/${slug}`
  return `/experiences/${slug}`
}

export function findExperienceLandingSlug(value: string): ExperienceLandingSlug | undefined {
  return EXPERIENCE_LANDING_SLUGS.find(slug => slug === value)
}

export const EXPERIENCE_LANDING_PATHS: readonly string[] =
  EXPERIENCE_LANDING_SLUGS.map(experienceLandingPath)

export function isExperienceLandingMarkdownPath(pathname: string): boolean {
  const match = /^\/md\/(explore|experiences)\/([^/]+)$/.exec(pathname)
  if (!match) return false
  try {
    const slug = findExperienceLandingSlug(decodeURIComponent(match[2] ?? ''))
    return !!slug && experienceLandingPath(slug) === `/${match[1]}/${slug}`
  } catch {
    return false
  }
}
