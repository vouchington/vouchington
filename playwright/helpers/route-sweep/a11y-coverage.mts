import { TOPIC_FAMILY_PREFIXES } from './aliases.mts'
import { SEEDED_ROUTE_SWEEP_DEFAULTS as SEEDED, SIGNED_OUT_REDIRECT_PATTERNS } from './catalog.mts'
import { classifyAppRoutePattern, type SweepRouteEntry } from './discover.mts'
import { DYNAMIC_SWEEP_RESOLVERS } from './dynamic-routes.mts'
import { SEEDED_ROUTE_SWEEP_FIXTURES } from './seeded-fixtures.mts'

export type RouteA11yViewer = 'signed-out' | 'administrator'

/** How the axe checks cover a page. `missing` fails the repository policy scan. */
type RouteA11yCoverage =
  | { kind: 'checked'; path: string; viewers: readonly RouteA11yViewer[] }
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

/** Pages route-a11y-seeded.spec.mts opens. It creates a record for each, except the seeded podcast category. */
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
  // The tag pages and the recommendations send a signed-out visitor to sign-in.
  '/card/[id]/tags/[objectType]',
  '/discussion/[id]/tags/[objectType]',
  '/topic-recommendations',
  // Sends a signed-out visitor to the home page.
  '/referral-program/[id]/validations',
  // The seeded story has no public feed item.
  '/story/[id]',
])

/** These send a signed-in viewer to the feed. */
const SIGNED_OUT_ONLY: ReadonlySet<string> = new Set(['/', '/login'])

/** Pages that always redirect, with the page they lead to. A topic root opens its first tab with posts. */
const REDIRECTS: Readonly<Record<string, string>> = {
  ...Object.fromEntries(
    TOPIC_FAMILY_PREFIXES.filter(family => family !== '/instance/[id]').map(family => [
      family,
      '/card/[id]/experiences',
    ]),
  ),
  '/communities/[slug]/posts/create': '/discussions/create',
  '/curated-asides': '/curated-asides/topics',
}

const UNCHECKED_REASONS: Readonly<Record<string, string>> = {
  '/communities/[slug]/settings/moderation/evals':
    'Needs a paid moderator and an active eval classifier',
  '/copyright/notices/[id]/complaint': 'Needs an EU notice, and EU filing is off by default',
}

/**
 * Pages every topic type builds with the same factory, so checking the card's is enough. List a new
 * page here only when it does too.
 */
const SHARED_TOPIC_PAGES: ReadonlySet<string> = new Set([
  '/experiences',
  '/latest',
  '/news',
  '/posts',
  '/referral-links',
  '/reviews',
  '/settings/about',
  '/settings/aliases',
  '/settings/domains',
  '/settings/merge',
  '/tags/[objectType]',
])

function sharedTopicCoverage(page: string): RouteA11yCoverage {
  return SHARED_TOPIC_PAGES.has(page)
    ? { kind: 'same-as', pattern: `/card/[id]${page}` }
    : { kind: 'missing' }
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
  // Only the behavior form differs by topic type.
  const isOwnForm = family === '/card/[id]' || page === '/settings/behavior'
  if (!isOwnForm) return sharedTopicCoverage(page)
  const parent = DYNAMIC_SWEEP_RESOLVERS[family]?.resolve(SEEDED_ROUTE_SWEEP_FIXTURES)
  return parent
    ? { kind: 'checked', path: `${parent}${page}`, viewers: ['administrator'] }
    : { kind: 'missing' }
}

function sweptPageViewers({ pattern, personas }: SweepRouteEntry): RouteA11yViewer[] {
  if (SIGNED_OUT_ONLY.has(pattern)) return ['signed-out']
  const isPublic = personas.includes('signed-out') && !NOT_OPEN_SIGNED_OUT.has(pattern)
  return isPublic ? ['signed-out', 'administrator'] : ['administrator']
}

export function routeA11yCoverage(pattern: string): RouteA11yCoverage {
  const reason = UNCHECKED_REASONS[pattern]
  if (reason) return { kind: 'unchecked', reason }
  if (pattern.startsWith('/instance/')) {
    return { kind: 'unchecked', reason: 'The fediverse flag is off by default' }
  }
  if (SEEDED_PATTERNS.has(pattern)) return { kind: 'seeded' }
  const target = REDIRECTS[pattern]
  if (target) return { kind: 'same-as', pattern: target }
  const administratorPath = ADMINISTRATOR_PATHS[pattern]
  if (administratorPath)
    return { kind: 'checked', path: administratorPath, viewers: ['administrator'] }

  const route = classifyAppRoutePattern(pattern)
  switch (route.kind) {
    case 'excluded':
      return { kind: 'unchecked', reason: route.reason }
    case 'admin-only':
      return pattern.includes('[')
        ? topicSettingsCoverage(pattern)
        : { kind: 'checked', path: pattern, viewers: ['administrator'] }
    case 'alias':
      if (route.canonical.startsWith('/card/[id]')) {
        return sharedTopicCoverage(route.canonical.slice('/card/[id]'.length))
      }
      return route.canonical.startsWith('/')
        ? { kind: 'same-as', pattern: route.canonical }
        : { kind: 'missing' }
    case 'sweep':
      return {
        kind: 'checked',
        path: route.resolve(SEEDED_ROUTE_SWEEP_FIXTURES),
        viewers: sweptPageViewers(route),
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
    ...NOT_OPEN_SIGNED_OUT,
    ...SIGNED_OUT_ONLY,
    ...Object.keys(REDIRECTS),
    ...Object.keys(UNCHECKED_REASONS),
  ].filter(pattern => !existing.has(pattern))
}
