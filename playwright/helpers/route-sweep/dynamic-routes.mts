import type { RouteSweepFixtures, RouteSweepPersona } from './catalog.mts'

interface DynamicRouteSweepSpec {
  personas: readonly RouteSweepPersona[]
  resolve: (fixtures: RouteSweepFixtures) => string
}

const PUBLIC_AND_MEMBER: readonly RouteSweepPersona[] = ['signed-out', 'member']
const PUBLIC_MEMBER_PLUS: readonly RouteSweepPersona[] = ['signed-out', 'member', 'plus']
const COMMUNITY_PUBLIC: readonly RouteSweepPersona[] = ['signed-out', 'member', 'community-owner']
const COMMUNITY_ALL: readonly RouteSweepPersona[] = [
  'signed-out',
  'member',
  'plus',
  'community-owner',
]
const OWNER_ONLY: readonly RouteSweepPersona[] = ['community-owner']

function profileTab(tab: string): DynamicRouteSweepSpec {
  return { personas: PUBLIC_AND_MEMBER, resolve: f => `/user/${f.username}/${tab}` }
}

export const DYNAMIC_SWEEP_RESOLVERS: Readonly<Record<string, DynamicRouteSweepSpec>> = {
  '/explore/[vertical]': {
    personas: PUBLIC_AND_MEMBER,
    resolve: () => '/explore/credit-card-data-points',
  },
  '/article/[id]': { personas: PUBLIC_AND_MEMBER, resolve: f => `/article/${f.articleId}` },
  '/blog-post/[id]': { personas: PUBLIC_AND_MEMBER, resolve: f => `/blog-post/${f.blogPostId}` },
  '/card/[id]': { personas: PUBLIC_MEMBER_PLUS, resolve: f => `/card/${f.cardId}` },
  '/card/[id]/experiences': {
    personas: PUBLIC_AND_MEMBER,
    resolve: f => `/card/${f.cardId}/experiences`,
  },
  // The global seed links four articles to this card's feed. The default card has none.
  '/card/[id]/latest': {
    personas: PUBLIC_AND_MEMBER,
    resolve: () => '/card/test-news-source/latest',
  },
  '/card/[id]/news': { personas: PUBLIC_AND_MEMBER, resolve: f => `/card/${f.cardId}/news` },
  '/card/[id]/posts': { personas: PUBLIC_AND_MEMBER, resolve: f => `/card/${f.cardId}/posts` },
  '/card/[id]/referral-links': {
    personas: PUBLIC_AND_MEMBER,
    resolve: f => `/card/${f.cardId}/referral-links`,
  },
  '/card/[id]/reviews': { personas: PUBLIC_AND_MEMBER, resolve: f => `/card/${f.cardId}/reviews` },
  '/card/[id]/tags/[objectType]': {
    personas: PUBLIC_AND_MEMBER,
    resolve: f => `/card/${f.cardId}/tags/topic`,
  },
  '/communities/[slug]': {
    personas: COMMUNITY_ALL,
    resolve: f => `/communities/${f.communitySlug}`,
  },
  '/communities/[slug]/lists/[itemType]': {
    personas: COMMUNITY_PUBLIC,
    resolve: f => `/communities/${f.communitySlug}/lists/topics`,
  },
  '/communities/[slug]/members': {
    personas: COMMUNITY_ALL,
    resolve: f => `/communities/${f.communitySlug}/members`,
  },
  '/communities/[slug]/news': {
    personas: COMMUNITY_PUBLIC,
    resolve: f => `/communities/${f.communitySlug}/news`,
  },
  '/communities/[slug]/news/sources': {
    personas: COMMUNITY_PUBLIC,
    resolve: f => `/communities/${f.communitySlug}/news/sources`,
  },
  '/communities/[slug]/news/topics': {
    personas: COMMUNITY_PUBLIC,
    resolve: f => `/communities/${f.communitySlug}/news/topics`,
  },
  '/communities/[slug]/posts/create': {
    personas: ['member', 'plus', 'community-owner'],
    resolve: f => `/communities/${f.communitySlug}/posts/create`,
  },
  '/communities/[slug]/settings': {
    personas: OWNER_ONLY,
    resolve: f => `/communities/${f.communitySlug}/settings`,
  },
  '/communities/[slug]/settings/applications': {
    personas: OWNER_ONLY,
    resolve: f => `/communities/${f.communitySlug}/settings/applications`,
  },
  '/communities/[slug]/settings/invites': {
    personas: OWNER_ONLY,
    resolve: f => `/communities/${f.communitySlug}/settings/invites`,
  },
  '/communities/[slug]/settings/moderation': {
    personas: OWNER_ONLY,
    resolve: f => `/communities/${f.communitySlug}/settings/moderation`,
  },
  '/communities/[slug]/settings/moderation/analytics': {
    personas: OWNER_ONLY,
    resolve: f => `/communities/${f.communitySlug}/settings/moderation/analytics`,
  },
  '/communities/[slug]/settings/modlog': {
    personas: OWNER_ONLY,
    resolve: f => `/communities/${f.communitySlug}/settings/modlog`,
  },
  '/communities/[slug]/settings/pinned-posts': {
    personas: OWNER_ONLY,
    resolve: f => `/communities/${f.communitySlug}/settings/pinned-posts`,
  },
  '/compare/[slugPair]': {
    personas: PUBLIC_AND_MEMBER,
    resolve: f => `/compare/${f.compareSlugPair}`,
  },
  '/experience/[id]': {
    personas: PUBLIC_AND_MEMBER,
    resolve: f => `/experience/${f.experienceId}`,
  },
  '/discussion/[id]': {
    personas: PUBLIC_MEMBER_PLUS,
    resolve: f => `/discussion/${f.discussionId}`,
  },
  '/discussion/[id]/comment/[commentId]': {
    personas: PUBLIC_AND_MEMBER,
    resolve: f => `/discussion/${f.discussionId}/comment/${f.discussionCommentId}`,
  },
  '/discussion/[id]/edit': {
    personas: ['member'],
    resolve: f => `/discussion/${f.editableDiscussionId}/edit`,
  },
  '/discussion/[id]/tags/[objectType]': {
    personas: PUBLIC_AND_MEMBER,
    resolve: f => `/discussion/${f.discussionId}/tags/topic`,
  },
  '/domain/[id]': { personas: PUBLIC_AND_MEMBER, resolve: f => `/domain/${f.domainId}` },
  '/landing/[idOrUsername]': {
    personas: PUBLIC_AND_MEMBER,
    resolve: f => `/@${f.landingUsername}`,
  },
  '/landing/[idOrUsername]/[slug]': {
    personas: PUBLIC_AND_MEMBER,
    resolve: f => `/@${f.landingUsername}/${f.landingSlug}`,
  },
  '/referral-program/[id]': {
    personas: PUBLIC_AND_MEMBER,
    resolve: f => `/referral-program/${f.referralProgramId}`,
  },
  '/referral-program/[id]/validations': {
    personas: PUBLIC_AND_MEMBER,
    resolve: f => `/referral-program/${f.referralProgramId}/validations`,
  },
  '/review/[id]': { personas: PUBLIC_AND_MEMBER, resolve: f => `/review/${f.reviewId}` },
  '/rewards-program-status/[id]': {
    personas: PUBLIC_AND_MEMBER,
    resolve: f => `/rewards-program-status/${f.rewardsProgramStatusId}`,
  },
  '/rewards-program/[id]': {
    personas: PUBLIC_AND_MEMBER,
    resolve: f => `/rewards-program/${f.rewardsProgramId}`,
  },
  '/story/[id]': { personas: PUBLIC_AND_MEMBER, resolve: f => `/story/${f.storyId}` },
  '/topic/[id]': { personas: PUBLIC_AND_MEMBER, resolve: f => `/topic/${f.topicId}` },
  '/user/[idOrUsername]': { personas: PUBLIC_MEMBER_PLUS, resolve: f => `/user/${f.username}` },
  '/user/[idOrUsername]/comments': {
    personas: PUBLIC_AND_MEMBER,
    resolve: f => `/user/${f.username}/comments`,
  },
  '/user/[idOrUsername]/communities/member': {
    personas: PUBLIC_AND_MEMBER,
    resolve: f => `/user/${f.username}/communities/member`,
  },
  '/user/[idOrUsername]/discussions': profileTab('discussions'),
  '/user/[idOrUsername]/posts': profileTab('posts'),
  '/user/[idOrUsername]/shared': profileTab('shared'),
  '/user/[idOrUsername]/vouched': profileTab('vouched'),
  '/user/[idOrUsername]/referral-links': {
    personas: PUBLIC_AND_MEMBER,
    resolve: f => `/user/${f.username}/referral-links`,
  },
  '/user/[idOrUsername]/reviews': {
    personas: PUBLIC_AND_MEMBER,
    resolve: f => `/user/${f.username}/reviews`,
  },
  '/user/[idOrUsername]/rss-feeds/following': {
    personas: PUBLIC_AND_MEMBER,
    resolve: f => `/user/${f.username}/rss-feeds/following`,
  },
  '/user/[idOrUsername]/rss-feeds/viewed': {
    personas: ['member'],
    resolve: f => `/user/${f.memberUsername}/rss-feeds/viewed`,
  },
  '/user/[idOrUsername]/topics/following': {
    personas: PUBLIC_AND_MEMBER,
    resolve: f => `/user/${f.username}/topics/following`,
  },
  '/user/[idOrUsername]/users/followers': {
    personas: PUBLIC_AND_MEMBER,
    resolve: f => `/user/${f.username}/users/followers`,
  },
  '/user/[idOrUsername]/users/following': {
    personas: PUBLIC_AND_MEMBER,
    resolve: f => `/user/${f.username}/users/following`,
  },
}
