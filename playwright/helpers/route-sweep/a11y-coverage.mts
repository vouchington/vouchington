import { TOPIC_FAMILY_PREFIXES } from './aliases.mts'
import { SEEDED_ROUTE_SWEEP_DEFAULTS as SEEDED, SIGNED_OUT_REDIRECT_PATTERNS } from './catalog.mts'
import { classifyAppRoutePattern } from './discover.mts'
import { DYNAMIC_SWEEP_RESOLVERS } from './dynamic-routes.mts'
import { SEEDED_ROUTE_SWEEP_FIXTURES } from './seeded-fixtures.mts'

/** How the axe checks cover a page. `missing` fails the repository policy scan. */
type RouteA11yCoverage =
  | { kind: 'checked'; path: string; isPublic: boolean }
  | { kind: 'seeded' }
  | { kind: 'same-as'; pattern: string }
  | { kind: 'unchecked'; reason: string }
  | { kind: 'missing' }

/** Pages outside the route sweep that open for an administrator with the global seed. */
const ADMINISTRATOR_PATHS: Readonly<Record<string, string>> = {
  '/article/[id]/edit': `/article/${SEEDED.articleId}/edit`,
  '/blog-post/[id]/edit': `/blog-post/${SEEDED.blogPostId}/edit`,
  '/crawler/[id]': '/crawler/019c64e6-3000-7000-8000-000000000001',
  '/crawler/[id]/edit': '/crawler/019c64e6-3000-7000-8000-000000000001/edit',
  '/referral-program/[id]/settings/validations': `/referral-program/${SEEDED.referralProgramId}/settings/validations`,
  '/referral-program/[id]/validations/new': `/referral-program/${SEEDED.referralProgramId}/validations/new`,
  '/topic-claims/[slug]': '/topic-claims/test-news-source',
  '/user/[idOrUsername]/admin': `/user/${SEEDED.username}/admin`,
}

/** Pages that need a record of their own. route-a11y-seeded.spec.mts creates one for each. */
export const SEEDED_A11Y_PATTERNS = [
  '/bank-account/[id]/settings/behavior',
  '/communities/[slug]/apply',
  '/communities/[slug]/settings/moderation/modmail/[threadId]',
  '/communities/invite/[code]',
  '/copyright/notices/[id]',
  '/copyright/notices/[id]/appeal',
  '/copyright/notices/[id]/counter-notice',
  '/copyright/notices/[id]/guest',
  '/landing/[idOrUsername]/[slug]/analytics',
  '/link/[id]',
  '/list/[id]',
  '/messages/[conversationId]',
  '/messages/modmail/[communitySlug]/[threadId]',
  '/my/landing-page/[slug]',
  '/my/landing-page/[slug]/analytics',
  '/podcasts/[category]',
  '/referral-program/[id]/validations/[validationId]',
  '/source/[id]/crawls',
  '/source/[id]/crawls/[crawlId]',
  '/source/[id]/settings/behavior',
  '/source/[id]/settings/source',
  '/topic-recommendations/[slug]/edit',
  '/url/[urlValue]',
  '/url/[urlValue]/crawls/[crawlId]',
] as const

const SEEDED_PATTERNS: ReadonlySet<string> = new Set(SEEDED_A11Y_PATTERNS)

/** Swept signed out, but these pages do not open for a signed-out visitor with the global seed. */
const NOT_OPEN_SIGNED_OUT: ReadonlySet<string> = new Set([
  ...SIGNED_OUT_REDIRECT_PATTERNS,
  '/card/[id]/tags/[objectType]',
  '/discussion/[id]/tags/[objectType]',
  // The seeded story has no public feed item.
  '/story/[id]',
  '/topic-recommendations',
])

const UNCHECKED_REASONS: Readonly<Record<string, string>> = {
  '/communities/[slug]/settings/moderation/evals':
    'Needs a paid moderator and an active eval classifier',
  '/copyright/notices/[id]/complaint': 'Needs an EU notice, and EU filing is off by default',
}

function topicSettingsCoverage(pattern: string): RouteA11yCoverage {
  const family = TOPIC_FAMILY_PREFIXES.find(prefix => pattern.startsWith(`${prefix}/`))
  if (!family) return { kind: 'missing' }
  const page = pattern.slice(family.length)
  if (page === '/settings') return { kind: 'same-as', pattern: '/card/[id]/settings/about' }
  // Only a source has a feed to edit. The page answers 404 for every other type.
  if (page === '/settings/source') {
    return { kind: 'same-as', pattern: '/source/[id]/settings/source' }
  }
  // All topic types share one component for each page. Only the behavior form differs by type.
  const isOwnForm = family === '/card/[id]' || page === '/settings/behavior'
  if (!isOwnForm) return { kind: 'same-as', pattern: `/card/[id]${page}` }
  const parent = DYNAMIC_SWEEP_RESOLVERS[family]?.resolve(SEEDED_ROUTE_SWEEP_FIXTURES)
  return parent
    ? { kind: 'checked', path: `${parent}${page}`, isPublic: false }
    : { kind: 'missing' }
}

export function routeA11yCoverage(pattern: string): RouteA11yCoverage {
  const reason = UNCHECKED_REASONS[pattern]
  if (reason) return { kind: 'unchecked', reason }
  if (pattern.startsWith('/instance/')) {
    return { kind: 'unchecked', reason: 'The fediverse flag is off by default' }
  }
  if (SEEDED_PATTERNS.has(pattern)) return { kind: 'seeded' }
  const administratorPath = ADMINISTRATOR_PATHS[pattern]
  if (administratorPath) return { kind: 'checked', path: administratorPath, isPublic: false }

  const route = classifyAppRoutePattern(pattern)
  switch (route.kind) {
    case 'excluded':
      return { kind: 'unchecked', reason: route.reason }
    case 'admin-only':
      return pattern.includes('[')
        ? topicSettingsCoverage(pattern)
        : { kind: 'checked', path: pattern, isPublic: false }
    case 'alias':
      return route.canonical.startsWith('/')
        ? { kind: 'same-as', pattern: route.canonical }
        : { kind: 'missing' }
    case 'sweep':
      return {
        kind: 'checked',
        path: route.resolve(SEEDED_ROUTE_SWEEP_FIXTURES),
        isPublic: route.personas.includes('signed-out') && !NOT_OPEN_SIGNED_OUT.has(pattern),
      }
  }
}

/** Pages that no axe check opens, directly or through a page with the same component. */
export function routesWithoutA11yCheck(patterns: readonly string[]): string[] {
  const existing = new Set(patterns)
  return patterns.filter(pattern => {
    const coverage = routeA11yCoverage(pattern)
    if (coverage.kind !== 'same-as') return coverage.kind === 'missing'
    const target = routeA11yCoverage(coverage.pattern).kind
    return !existing.has(coverage.pattern) || (target !== 'checked' && target !== 'seeded')
  })
}

/** Entries above for pages that no longer exist. */
export function staleA11yEntries(patterns: readonly string[]): string[] {
  const existing = new Set(patterns)
  return [
    ...Object.keys(ADMINISTRATOR_PATHS),
    ...SEEDED_A11Y_PATTERNS,
    ...Object.keys(UNCHECKED_REASONS),
  ].filter(pattern => !existing.has(pattern))
}
