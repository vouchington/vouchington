/**
 * Dynamic routes that either share an identical Next.js route factory with a swept canonical route
 * or require per-feature entity state covered by dedicated specs.
 */
export const DYNAMIC_ALIAS_OR_FEATURE_SCOPED_PATTERNS: Readonly<Record<string, string>> = {
  '/article/[id]/comment/[commentId]': '/discussion/[id]/comment/[commentId]',
  '/article/[id]/edit': 'admin-only article edit',
  '/article/[id]/tags/[objectType]': '/discussion/[id]/tags/[objectType]',
  '/blog-post/[id]/comment/[commentId]': '/discussion/[id]/comment/[commentId]',
  '/blog-post/[id]/edit': 'admin-only blog edit',
  '/blog-post/[id]/tags/[objectType]': '/discussion/[id]/tags/[objectType]',
  '/communities/[slug]/apply': 'private community application flow (covered in community specs)',
  '/communities/[slug]/settings/moderation/evals':
    'Moderator eval gate (covered by moderator-evals.spec.mts)',
  '/communities/[slug]/settings/moderation/modmail/[threadId]': 'modmail thread spec',
  '/communities/invite/[code]': 'invite redemption flow (covered in community-test-ids.spec.mts)',
  '/copyright/notices/[id]': 'copyright case detail (covered in copyright-case-routes.spec.mts)',
  '/copyright/notices/[id]/appeal': 'copyright case appeal (covered in copyright specs)',
  '/copyright/notices/[id]/complaint': 'copyright case complaint (covered in copyright specs)',
  '/copyright/notices/[id]/counter-notice': 'copyright counter-notice (covered in copyright specs)',
  '/copyright/notices/[id]/guest': 'copyright guest view (covered in copyright-guest-filing)',
  '/crawler/[id]': 'admin-only crawler detail',
  '/crawler/[id]/edit': 'admin-only crawler edit',
  '/experience/[id]/comment/[commentId]': '/discussion/[id]/comment/[commentId]',
  '/experience/[id]/edit': '/discussion/[id]/edit',
  '/experience/[id]/tags/[objectType]': '/discussion/[id]/tags/[objectType]',
  '/landing/[idOrUsername]/[slug]/analytics': 'owner landing-page analytics spec',
  '/link/[id]': 'link post detail (covered in link-post-detail.spec.mts)',
  '/link/[id]/comment/[commentId]': '/discussion/[id]/comment/[commentId]',
  '/link/[id]/tags/[objectType]': '/discussion/[id]/tags/[objectType]',
  '/list/[id]': 'user list detail (covered in lists.spec.mts)',
  '/messages/[conversationId]': 'direct message thread (covered in direct-messages.spec.mts)',
  '/messages/modmail/[communitySlug]/[threadId]': 'modmail thread (covered in modmail.spec.mts)',
  '/my/landing-page/[slug]': 'owner landing page editor (covered in landing-page-content.spec.mts)',
  '/my/landing-page/[slug]/analytics':
    'owner landing analytics (covered in landing-page-analytics)',
  '/podcasts/[category]': 'podcast category filter (covered in podcasts.spec.mts)',
  '/referral-program/[id]/validations/[validationId]': 'validation detail spec',
  '/referral-program/[id]/validations/new': 'validation creation spec',
  '/review/[id]/comment/[commentId]': '/discussion/[id]/comment/[commentId]',
  '/review/[id]/edit': '/discussion/[id]/edit',
  '/review/[id]/tags/[objectType]': '/discussion/[id]/tags/[objectType]',
  '/source/[id]/crawls': 'admin source crawls (covered in manage-source-crawls.spec.mts)',
  '/source/[id]/crawls/[crawlId]': 'admin source crawl detail',
  '/story/[id]/comment/[commentId]': '/discussion/[id]/comment/[commentId]',
  '/story/[id]/tags/[objectType]': '/discussion/[id]/tags/[objectType]',
  '/topic-claims/[slug]': 'admin topic claim review',
  '/topic-recommendations/[slug]/edit': 'recommendation edit spec',
  '/url/[urlValue]': 'admin URL detail',
  '/url/[urlValue]/crawls/[crawlId]': 'admin URL crawl detail',
  '/user/[idOrUsername]/admin': 'admin-only user management',
}

export const TOPIC_FAMILY_PREFIXES = [
  '/bank-account/[id]',
  '/card/[id]',
  '/instance/[id]',
  '/referral-program/[id]',
  '/rewards-program-status/[id]',
  '/rewards-program/[id]',
  '/source/[id]',
  '/topic/[id]',
] as const

const SEEDED_TOPIC_FAMILIES = TOPIC_FAMILY_PREFIXES.filter(family => family !== '/instance/[id]')

/** Pages that always redirect, with the page they lead to. A topic root opens its first tab with posts. */
export const REDIRECT_PATTERNS: Readonly<Record<string, string>> = {
  ...Object.fromEntries(SEEDED_TOPIC_FAMILIES.map(family => [family, '/card/[id]/experiences'])),
  ...Object.fromEntries(
    SEEDED_TOPIC_FAMILIES.map(family => [`${family}/discussions`, '/card/[id]/posts']),
  ),
  '/admin': '/urls',
  '/admin/dashboard': '/urls',
  '/communities/[slug]/lists': '/communities/[slug]/lists/[itemType]',
  '/communities/[slug]/posts/create': '/discussions/create',
  '/curated-asides': '/curated-asides/topics',
}

export const COMMUNITY_OWNER_SETTINGS_PATTERNS = new Set([
  '/communities/[slug]/settings',
  '/communities/[slug]/settings/applications',
  '/communities/[slug]/settings/invites',
  '/communities/[slug]/settings/moderation',
  '/communities/[slug]/settings/moderation/analytics',
  '/communities/[slug]/settings/modlog',
  '/communities/[slug]/settings/pinned-posts',
])

/**
 * Temporary route-level deferrals for confirmed product bugs filed as GitHub issues.
 * Each entry defers ONLY the single broken assertion on that exact route pattern while
 * keeping all other route-sweep invariants active.
 */
export const KNOWN_BARE_TITLE_BUG_PATTERNS: Readonly<Record<string, string>> = {}

export const KNOWN_NARROW_OVERFLOW_BUG_PATTERNS: Readonly<Record<string, string>> = {}

/** Signed out, these show a tab bar holding only the current tab. */
export const KNOWN_LONE_TAB_PATTERNS: Readonly<Record<string, string>> = {
  '/article/[id]': 'https://github.com/vouchington/vouchington/issues/9949',
  '/blog-post/[id]': 'https://github.com/vouchington/vouchington/issues/9949',
  '/card/[id]/latest': 'https://github.com/vouchington/vouchington/issues/9949',
  '/discussion/[id]': 'https://github.com/vouchington/vouchington/issues/9949',
  '/experience/[id]': 'https://github.com/vouchington/vouchington/issues/9949',
  '/referral-program/[id]': 'https://github.com/vouchington/vouchington/issues/9949',
  '/review/[id]': 'https://github.com/vouchington/vouchington/issues/9949',
  '/rewards-program-status/[id]': 'https://github.com/vouchington/vouchington/issues/9949',
  '/story/[id]': 'https://github.com/vouchington/vouchington/issues/9949',
  '/topic/[id]': 'https://github.com/vouchington/vouchington/issues/9949',
}
