export const SWEEP_PARTS = [1, 2, 3, 4] as const

export function sweepSpecName(part: number): string {
  return `route-sweep-${part}.spec.mts`
}

export const ROUTE_SWEEP_PERSONAS = [
  'signed-out',
  'member',
  'plus',
  'community-owner',
  'site-moderator',
] as const

export type RouteSweepPersona = (typeof ROUTE_SWEEP_PERSONAS)[number]

// 320px is a 1280px window at 400% zoom, the narrowest WCAG 1.4.10 asks a page to fit.
export const ROUTE_SWEEP_MOBILE_VIEWPORT = { width: 320, height: 844 } as const

export interface RouteSweepFixtures {
  articleId: string
  blogPostId: string
  cardId: string
  communitySlug: string
  compareSlugPair: string
  experienceId: string
  discussionCommentId: string
  discussionId: string
  domainId: string
  editableDiscussionId: string
  landingSlug: string
  landingUsername: string
  memberUsername: string
  popularCommunitySlug: string
  referralProgramId: string
  reviewId: string
  rewardsProgramId: string
  rewardsProgramStatusId: string
  storyId: string
  topicId: string
  username: string
}

export const SEEDED_ROUTE_SWEEP_DEFAULTS = {
  articleId: '019c64e6-f720-7005-a005-000000000001',
  blogPostId: '019c64e6-f720-7006-a006-000000000001',
  cardId: '019c64e6-f710-74cb-b36d-130af8ff1067',
  compareSlugPair: 'american-express-gold-vs-chase-sapphire-preferred',
  experienceId: '019c64e6-f720-7003-a003-000000000001',
  discussionCommentId: '019c64e6-f730-7001-8001-000000000001',
  discussionId: '019c64e6-f720-7001-a001-000000000001',
  domainId: '019c64e6-1000-7000-b000-000000000001',
  landingSlug: 'bonus',
  landingUsername: 'tests',
  memberUsername: 'tests',
  popularCommunitySlug: 'playwright-popular-community',
  referralProgramId: '019c64e6-b400-7000-b000-000000000001',
  reviewId: '019c64e6-f720-7002-a002-000000000001',
  rewardsProgramId: '019c64e6-b100-7000-b000-000000000001',
  rewardsProgramStatusId: '019c64e6-b200-7000-b000-000000000001',
  storyId: '019c64e6-f720-7004-a004-000000000001',
  topicId: '019c64e6-b300-7000-b000-000000000001',
  username: 'tests',
} as const

export const ROUTE_SWEEP_EXCLUDED_PATTERNS: Readonly<Record<string, string>> = {
  '/[...unmatched]':
    'Always renders the 404 boundary, exercised by the standalone origin smoke test',
  '/auth/callback/apple': 'OAuth callback requiring external provider state',
  '/auth/callback/broker': 'OAuth broker callback requiring provider handoff state',
  '/auth/callback/github': 'OAuth callback requiring external provider state',
  '/auth/callback/linkedin': 'OAuth callback requiring external provider state',
  '/auth/callback/microsoft': 'OAuth callback requiring external provider state',
  '/auth/callback/x': 'OAuth callback requiring external provider state',
  '/copyright/eu-notices/new': 'Feature-gated by EU DSA jurisdiction availability',
  '/email/unsubscribe': 'Requires a signed HMAC email unsubscribe token',
  '/fediverse': 'Feature-gated behind the fediverse flag (off by default)',
  '/healthz': 'Plain infrastructure health-check probe',
  '/instances': 'Feature-gated behind the fediverse flag (off by default)',
  '/moderation-transparency':
    'Feature-gated behind the moderationTransparency flag (off by default)',
  '/notification-redirect': 'Redirect-only trampoline requiring a notification id',
  '/oauth/consent': 'Requires an active OAuth client_id and redirect_uri',
  '/session-renewal': 'Internal session-renewal trampoline',
  '/test-markdown-html': 'Internal markdown fixture page',
}

export const ADMIN_ONLY_STATIC_PATTERNS = new Set([
  '/articles/create',
  '/blog/create',
  '/crawlers',
  '/curated-asides',
  '/curated-asides/communities',
  '/curated-asides/sources',
  '/curated-asides/topics',
  '/growth',
  '/memberships/grants',
  '/posts/review-queue',
  '/report-integrity/flags',
  '/report-integrity/penalties',
  '/rss-feed-categories',
  '/topics/aliases',
  '/topics/create',
])

export const SITE_MODERATOR_PATTERNS = new Set([
  '/appeals',
  '/copyright/email-review',
  '/copyright/review-queue',
  '/disputes',
  '/reports',
])

export const AUTHENTICATED_STATIC_PATTERNS = new Set([
  '/communities/create',
  '/copyright/notices',
  '/experiences/create',
  '/discussions/create',
  '/links/create',
  '/messages',
  '/messages/new',
  '/reviews/create',
  '/topic-recommendations/create',
  '/urls',
  '/users',
])

export const PLUS_SWEEP_PATTERNS = new Set([
  '/',
  '/card/[id]',
  '/communities',
  '/communities/[slug]',
  '/communities/[slug]/members',
  '/communities/[slug]/posts/create',
  '/communities/create',
  '/copyright',
  '/copyright/notices',
  '/copyright/notices/new',
  '/experiences',
  '/experiences/create',
  '/discussion/[id]',
  '/discussions',
  '/discussions/create',
  '/feed/news',
  '/feed/podcasts',
  '/feed/posts',
  '/feed/referral-links',
  '/feed/videos',
  '/links/create',
  '/messages',
  '/messages/new',
  '/my/account-status',
  '/my/api-keys',
  '/my/data',
  '/my/household',
  '/my/identity',
  '/my/membership',
  '/my/notifications',
  '/my/preferences',
  '/my/privacy',
  '/my/profile',
  '/my/referrals',
  '/news',
  '/plans',
  '/posts',
  '/reviews',
  '/reviews/create',
  '/topic-recommendations',
  '/topic-recommendations/create',
  '/topics',
  '/user/[idOrUsername]',
])

export const COMMUNITY_OWNER_CORE_PATTERNS = new Set([
  '/',
  '/communities',
  '/communities/create',
  '/discussions',
  '/feed/news',
  '/plans',
])

export const SITE_MODERATOR_CORE_PATTERNS = new Set([
  '/',
  '/communities',
  '/copyright',
  '/discussions',
  '/feed/news',
  '/topics',
  '/urls',
  '/users',
])

export const SIGNED_OUT_REDIRECT_PATTERNS = new Set([
  '/discussions/create',
  '/feed/news',
  '/messages',
  '/my/profile',
])
