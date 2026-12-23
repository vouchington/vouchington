import { sourceFeedNav } from './feed-type-nav'
import type { NavIntentId } from './types'

/**
 * The one mapping of pages to sidebar sections. A path covers itself and every page under it, on
 * whole segments, and the longest listed path wins. `resolver.test.ts` checks it against the routes
 * in `web/app` and against the sidebar links.
 */
const SECTION_ROUTES: Partial<Record<NavIntentId, readonly string[]>> = {
  news: ['/feed/news', '/my/news-items', '/my/news-sources', '/news', '/news-sources'],
  podcasts: [
    '/feed/podcasts',
    '/my/podcast-episodes',
    '/my/podcasts',
    '/podcast-episodes',
    '/podcasts',
  ],
  videos: ['/channels', '/feed/videos', '/my/channels', '/my/videos', '/videos'],
  posts: [
    '/article',
    '/articles',
    '/blog',
    '/blog-post',
    '/curated-asides',
    '/discussion',
    '/discussions',
    '/experience',
    '/experiences',
    '/explore',
    '/feed/posts',
    '/link',
    '/links',
    '/my/posts',
    '/posts',
    '/review',
    '/reviews',
    '/stories',
    '/story',
  ],
  topics: [
    '/admin/topic-claims',
    '/bank-account',
    '/card',
    '/cards',
    '/compare',
    '/my/topics',
    '/referral-program',
    '/rewards-program',
    '/rewards-program-status',
    '/rewards-program-statuses',
    '/rewards-programs',
    '/rss-feed-categories',
    '/spending-categories',
    '/topic',
    '/topic-claims',
    '/topic-recommendations',
    '/topics',
  ],
  'referral-links': [
    '/feed/referral-links',
    '/my/referral-links',
    '/my/referrals',
    '/referral-programs',
  ],
  'web-search': [
    '/crawler',
    '/crawlers',
    '/domain',
    '/domains',
    '/my/domains',
    '/my/sources',
    '/my/urls',
    '/sources',
    '/url',
    '/urls',
    '/web-search',
  ],
  fediverse: ['/fediverse', '/instance', '/instances'],
  messages: ['/messages', '/my/notifications', '/notification-redirect'],
  'landing-pages': ['/my/landing-page', '/my/landing-pages'],
  communities: ['/communities', '/my/communities'],
  friends: ['/my/friend-recommendations', '/my/users', '/user', '/users'],
  lists: ['/list', '/my/lists'],
  settings: [
    '/memberships',
    '/moderation-transparency',
    '/my/account-status',
    '/my/api-keys',
    '/my/bans',
    '/my/cards',
    '/my/connected-apps',
    '/my/data',
    '/my/household',
    '/my/identity',
    '/my/identity-verification',
    '/my/language',
    '/my/membership',
    '/my/news-preferences',
    '/my/notification-settings',
    '/my/preferences',
    '/my/privacy',
    '/my/profile',
    '/my/removed-posts',
    '/my/rewards-program-point-valuations',
    '/my/rewards-program-statuses',
    '/my/spending-categories',
    '/my/warnings',
    '/plans',
  ],
  moderation: [
    '/admin/moderation-analytics',
    '/admin/modlog',
    '/admin/oauth-clients',
    '/appeals',
    '/copyright/email-review',
    '/copyright/review-queue',
    '/disputes',
    '/my/appeals',
    '/my/disputes',
    '/my/reports',
    '/posts/review-queue',
    '/report-integrity',
    '/reports',
  ],
  engineering: [
    '/admin/ai-costs',
    '/admin/dynamic-config',
    '/admin/evals',
    '/admin/postgresql',
    '/admin/queues',
    '/admin/valkey',
  ],
  growth: ['/growth'],
}

/** Pages with no section of their own. Their sidebar is the default one. */
const NO_SECTION_ROUTES = [
  '/auth/callback',
  '/email/unsubscribe',
  '/healthz',
  '/landing',
  '/login',
  '/oauth/consent',
  '/offline',
  '/session-renewal',
  '/test-markdown-html',
] as const

/** Also the default sidebar, until someone chooses a section for them. */
const UNDECIDED_ROUTES = ['/copyright'] as const

/** Entries for one page only, so that a new page under one of them still needs its own entry. */
export const EXACT_ROUTE_SECTIONS: ReadonlyMap<string, NavIntentId | null> = new Map([
  // The home page.
  ['/', 'news'],
  // Undecided, like UNDECIDED_ROUTES. Both redirect on the server.
  ['/admin', null],
  ['/admin/dashboard', null],
])

/** Sections that depend on the page's data. `section` applies until the data is known. */
export const DATA_DEPENDENT_ROUTES = {
  // `loadSourceNavIntent` (../source-nav-intent) and `TopicRouteLayout` read the feeds.
  '/source': { section: 'web-search', resolve: sourceFeedNav },
} as const

/** Exported so that the test can find a path that is listed twice. */
export const ROUTE_SECTION_ENTRIES: ReadonlyArray<readonly [string, NavIntentId | null]> = [
  ...Object.entries(SECTION_ROUTES).flatMap(([section, paths]) =>
    paths.map(path => [path, section as NavIntentId] as const),
  ),
  ...Object.entries(DATA_DEPENDENT_ROUTES).map(([path, { section }]) => [path, section] as const),
  ...[...NO_SECTION_ROUTES, ...UNDECIDED_ROUTES].map(path => [path, null] as const),
]

export const ROUTE_SECTIONS: ReadonlyMap<string, NavIntentId | null> = new Map(
  ROUTE_SECTION_ENTRIES,
)

/** Pages open to signed-out visitors, in a section that needs an account. They get the default. */
export const SIGNED_OUT_DEFAULT_ROUTES: ReadonlySet<string> = new Set(['/plans'])
