// barrel re-exports that are also available from their source files — intentional
export type {
  Post,
  PostMetrics,
  PostSearchResult,
  PostElection,
  ElectionVote,
  AuthorAside,
} from '../posts'
export type { Hostname, HostnameElection } from '../hostnames'
export type {
  Topic,
  TopicContentUpdate,
  TopicMetrics,
  TopicSearchResult,
  TopicElection,
} from '../topics'
export type { TopicExperienceInsights } from '../topic-experience-insights'
export type { AgentModeration, AgentModerationElection } from '../agents'
export type { ProfileLink, PublicUser, User, UserSearchResult } from '../user'
export type {
  LandingPage,
  LandingPageCandidates,
  LandingPageWithItems,
  PublicLandingPage,
} from '../landing-pages'
export type {
  IndividualCard,
  SpendingCategory,
  PointValuation,
  RewardsProgramStatus,
  Household,
  UserProfile,
  PrivateIdentity,
  FinancialProfile,
} from '../my'
export type { EntityRelation } from '@/lib/api/entity-relations'
export type { ViewRssFeed } from '../rss-feeds'
export type { RssFeedItem, RssFeedItemElection } from '../rss-feed-items'
export type { Serialized } from '@voucha/types/serialized'
export type { CommunityApplicationSummary as BackendCommunityApplicationSummary } from '@voucha/types/entities/community-application-summary'
export type { ReferralClickLogEntry as BackendReferralClickLogEntry } from '@voucha/types/entities/referral-click-log'
export type {
  Community as BackendCommunity,
  CommunityMember as BackendCommunityMember,
  CommunityMetrics as BackendCommunityMetrics,
  CommunityApplicationQuestion as BackendCommunityApplicationQuestion,
  CommunityApplication as BackendCommunityApplication,
  CommunityBan as BackendCommunityBan,
  CommunityRestriction as BackendCommunityRestriction,
  CommunityInvite as BackendCommunityInvite,
  CommunityListItem as BackendCommunityListItem,
  CommunityVisibility,
  CommunityMemberRosterVisibility,
  CommunityMemberRole,
  CommunityListType,
  CommunityListItemType,
  CommunityRestrictionType,
} from '@voucha/types/entities/community'
export type {
  Notification as BackendNotification,
  NotificationResult as BackendNotificationResult,
  NotificationHydration,
  NotificationKind,
  WebPushSubscriptionRecord,
} from '@voucha/types/entities/notification'
export type { PageInfo, ListResponse, PaginatedResult } from '@voucha/types/pagination'

export interface PublicCounts {
  counts_are_minimum: boolean
}
