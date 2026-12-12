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
): `/experiences/${ExperienceLandingSlug}` {
  return `/experiences/${slug}`
}

export function findExperienceLandingSlug(value: string): ExperienceLandingSlug | undefined {
  return EXPERIENCE_LANDING_SLUGS.find(slug => slug === value)
}

export const EXPERIENCE_LANDING_PATHS: readonly string[] =
  EXPERIENCE_LANDING_SLUGS.map(experienceLandingPath)

export function isExperienceLandingMarkdownPath(pathname: string): boolean {
  const prefix = '/md/experiences/'
  if (!pathname.startsWith(prefix)) return false
  try {
    return (
      findExperienceLandingSlug(decodeURIComponent(pathname.slice(prefix.length))) !== undefined
    )
  } catch {
    return false
  }
}
