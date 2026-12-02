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
  '/communities/[slug]/settings/moderation/modmail/[threadId]': 'modmail thread spec',
  '/communities/invite/[code]': 'invite redemption flow (covered in community-test-ids.spec.mts)',
  '/copyright/notices/[id]': 'copyright case detail (covered in copyright-case-routes.spec.mts)',
  '/copyright/notices/[id]/appeal': 'copyright case appeal (covered in copyright specs)',
  '/copyright/notices/[id]/complaint': 'copyright case complaint (covered in copyright specs)',
  '/copyright/notices/[id]/counter-notice': 'copyright counter-notice (covered in copyright specs)',
  '/copyright/notices/[id]/guest': 'copyright guest view (covered in copyright-guest-filing)',
  '/crawler/[id]': 'admin-only crawler detail',
  '/crawler/[id]/edit': 'admin-only crawler edit',
  '/data-point/[id]/comment/[commentId]': '/discussion/[id]/comment/[commentId]',
  '/data-point/[id]/edit': '/discussion/[id]/edit',
  '/data-point/[id]/tags/[objectType]': '/discussion/[id]/tags/[objectType]',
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
export const KNOWN_BARE_TITLE_BUG_PATTERNS: Readonly<Record<string, string>> = {
  '/user/[idOrUsername]/comments': 'vouchington/vouchington#7111',
  '/user/[idOrUsername]/communities/member': 'vouchington/vouchington#7111',
  '/user/[idOrUsername]/discussions': 'vouchington/vouchington#7111',
  '/user/[idOrUsername]/posts': 'vouchington/vouchington#7111',
  '/user/[idOrUsername]/referral-links': 'vouchington/vouchington#7111',
  '/user/[idOrUsername]/reviews': 'vouchington/vouchington#7111',
  '/user/[idOrUsername]/rss-feeds/following': 'vouchington/vouchington#7111',
  '/user/[idOrUsername]/rss-feeds/viewed': 'vouchington/vouchington#7111',
  '/user/[idOrUsername]/topics/following': 'vouchington/vouchington#7111',
  '/user/[idOrUsername]/users/followers': 'vouchington/vouchington#7111',
  '/user/[idOrUsername]/users/following': 'vouchington/vouchington#7111',
}

export const KNOWN_390PX_OVERFLOW_BUG_PATTERNS: Readonly<Record<string, string>> = {
  '/data-point/[id]': 'vouchington/vouchington#7112',
  '/discussion/[id]': 'vouchington/vouchington#7112',
  '/discussion/[id]/comment/[commentId]': 'vouchington/vouchington#7112',
  '/discussion/[id]/tags/[objectType]': 'vouchington/vouchington#7112',
  '/domain/[id]': 'vouchington/vouchington#7112',
  '/domains': 'vouchington/vouchington#7112',
  '/feed/podcasts': 'vouchington/vouchington#7117',
  '/feed/podcasts/friends': 'vouchington/vouchington#7117',
  '/feed/podcasts/sources': 'vouchington/vouchington#7117',
  '/feed/podcasts/topics': 'vouchington/vouchington#7117',
  '/feed/referral-links': 'vouchington/vouchington#7117',
  '/feed/referral-links/mutual': 'vouchington/vouchington#7117',
  '/my/channels/import-export': 'vouchington/vouchington#7117',
  '/my/channels/viewed': 'vouchington/vouchington#7117',
  '/my/communities/proxy-following': 'vouchington/vouchington#7117',
  '/my/communities/proxy-muted': 'vouchington/vouchington#7117',
  '/my/communities/saved': 'vouchington/vouchington#7117',
  '/my/news-items/hidden': 'vouchington/vouchington#7117',
  '/my/news-items/saved': 'vouchington/vouchington#7117',
  '/my/news-items/viewed': 'vouchington/vouchington#7117',
  '/my/news-sources/import-export': 'vouchington/vouchington#7117',
  '/my/news-sources/muted': 'vouchington/vouchington#7117',
  '/my/news-sources/viewed': 'vouchington/vouchington#7117',
  '/my/podcast-episodes/hidden': 'vouchington/vouchington#7117',
  '/my/podcast-episodes/saved': 'vouchington/vouchington#7117',
  '/my/podcast-episodes/viewed': 'vouchington/vouchington#7117',
  '/my/podcasts/import-export': 'vouchington/vouchington#7117',
  '/my/podcasts/viewed': 'vouchington/vouchington#7117',
  '/my/sources/import-export': 'vouchington/vouchington#7117',
  '/my/topics/import-export': 'vouchington/vouchington#7117',
  '/my/topics/viewed': 'vouchington/vouchington#7117',
  '/my/users/subscribed-posts': 'vouchington/vouchington#7117',
  '/my/videos/viewed': 'vouchington/vouchington#7117',
  '/review/[id]': 'vouchington/vouchington#7112',
  '/topic-recommendations': 'vouchington/vouchington#7120',
  '/user/[idOrUsername]/rss-feeds/viewed': 'vouchington/vouchington#7118',
}

export const KNOWN_404_CONSOLE_ERROR_BUG_PATTERNS: Readonly<Record<string, string>> = {
  '/my/data': 'vouchington/vouchington#7119',
}
