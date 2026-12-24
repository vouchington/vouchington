import type * as Api from './shared'
import type { PostType } from '../posts'
import type { ModeratorActionType } from '@ts-shared/utils/moderation-catalogs'

type Serialized<T> = Api.Serialized<T>
type PublicUser = Api.PublicUser
type BackendCommunity = Api.BackendCommunity
type BackendCommunityMember = Api.BackendCommunityMember
type BackendCommunityMetrics = Api.BackendCommunityMetrics
type BackendCommunityApplicationQuestion = Api.BackendCommunityApplicationQuestion
type BackendCommunityApplication = Api.BackendCommunityApplication
type BackendCommunityApplicationSummary = Api.BackendCommunityApplicationSummary
type BackendCommunityBan = Api.BackendCommunityBan
type BackendCommunityRestriction = Api.BackendCommunityRestriction
type BackendCommunityInvite = Api.BackendCommunityInvite
type BackendCommunityListItem = Api.BackendCommunityListItem
type CommunityVisibility = Api.CommunityVisibility
type CommunityMemberRosterVisibility = Api.CommunityMemberRosterVisibility
type CommunityMemberRole = Api.CommunityMemberRole
type CommunityListType = Api.CommunityListType
type CommunityListItemType = Api.CommunityListItemType
type CommunityRestrictionType = Api.CommunityRestrictionType
type BackendNotification = Api.BackendNotification
type BackendNotificationResult = Api.BackendNotificationResult
type WebPushSubscriptionRecord = Api.WebPushSubscriptionRecord
type PageInfo = Api.PageInfo
type ListResponse<T> = Api.ListResponse<T>
type PaginatedResult<TEntityType extends string = string> = Api.PaginatedResult<TEntityType>

// Re-export pagination types for consumers of this module

export type { PageInfo, ListResponse, PaginatedResult }

// Re-export community visibility enums for consumers

export type {
  CommunityVisibility,
  CommunityMemberRosterVisibility,
  CommunityMemberRole,
  CommunityListType,
  CommunityListItemType,
  CommunityRestrictionType,
}

// Community entity types — derived from canonical backend types via Serialized<T>

export type Community = Serialized<BackendCommunity>

export type CommunityMember = Serialized<BackendCommunityMember>

export type CommunityMetrics = Serialized<BackendCommunityMetrics>

export type CommunityApplicationQuestion = Omit<
  Serialized<BackendCommunityApplicationQuestion>,
  '__entity_type' | 'deleted_at'
> & {
  __entity_type?: 'community_application_question'
  deleted_at?: string | null
}

export type CommunityApplication = Serialized<BackendCommunityApplication>
export type CommunityApplicationSummary = Serialized<BackendCommunityApplicationSummary>
export type CommunityApplicationStatus = CommunityApplicationSummary['status']

export type CommunityBan = Omit<Serialized<BackendCommunityBan>, 'case_id'>
export type CommunityBanSummary = Omit<CommunityBan, 'reason'>

export interface CommunityBansResponseBody {
  results: Array<{ __entity_type: 'community_ban'; id: string }>
  page_info: PageInfo
  community_bans: Record<string, CommunityBanSummary>
  users: Record<string, PublicUser>
}

export type CommunityRestriction = Serialized<BackendCommunityRestriction>

export interface CommunityRestrictionsResponseBody {
  results: Array<{ __entity_type: 'community_restriction'; id: string }>
  page_info: PageInfo
  community_restrictions: Record<string, CommunityRestriction>
}

export interface ActivateCommunityRestrictionsResponseBody {
  community_restrictions: Record<string, CommunityRestriction>
}

export type CommunityInvite = Serialized<BackendCommunityInvite>

export type CreatedCommunityInvite = CommunityInvite & { code: string }

export interface ModeratorActionView {
  id: string
  community_id: string | null
  actor_user_id: string | null
  action_type: ModeratorActionType
  post_id: string | null
  target_user_id: string | null
  report_id: string | null
  review_dispute_id: string | null
  community_application_id: string | null
  reason: string | null
  metadata: Record<string, unknown>
  created_at: string
}

/** What moderation history says about a post one of its entries names. */
export interface ModlogPostView {
  id: string
  post_type: PostType
  title_state: 'shown' | 'deleted' | 'unavailable'
  title: string | null
  declared_language: string | null
  lingua_rs_detected_language: string | null
  can_open: boolean
  slug: string | null
  root_post_id: string | null
  root_post_type: PostType | null
  root_slug: string | null
  reinstate_source_key: string | null
}

export interface ModlogResponseBody {
  results: Array<{ __entity_type?: 'moderator_action'; id: string }>
  page_info: PageInfo
  moderator_actions: Record<string, ModeratorActionView>
  users: Record<string, PublicUser>
}

/** A community's history also says which posts its entries are about and what automod acted on. */
export interface CommunityModlogResponseBody extends ModlogResponseBody {
  posts: Record<string, ModlogPostView>
  automod_rules: Record<string, { rule_text: string | null }>
}

export type CommunityListItem = Serialized<BackendCommunityListItem>

// Notification entity types — derived from canonical backend types via Serialized<T>

export type Notification = Serialized<BackendNotification>

export type NotificationResult = Serialized<BackendNotificationResult>

export type WebPushSubscription = Serialized<WebPushSubscriptionRecord>

export type { PaginatedResponse } from './paginated-response'
