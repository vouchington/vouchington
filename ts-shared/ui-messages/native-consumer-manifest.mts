import { ACCESS_CLAIMS } from './native-consumer-manifest/access-claims.mts'
import { ACCOUNT_CLAIMS } from './native-consumer-manifest/account-claims.mts'
import { ANDROID_CLAIMS } from './native-consumer-manifest/android-claims.mts'
import { APPEALS_CLAIMS } from './native-consumer-manifest/appeals-claims.mts'
import { BOOKMARKS_CLAIMS } from './native-consumer-manifest/bookmarks-claims.mts'
import { CHAT_CLAIMS } from './native-consumer-manifest/chat-claims.mts'
import { COMMENTS_CLAIMS } from './native-consumer-manifest/comments-claims.mts'
import { COMMON_CLAIMS } from './native-consumer-manifest/common-claims.mts'
import { COMMUNITY_ACTIONS_CLAIMS } from './native-consumer-manifest/community-actions-claims.mts'
import { COMMUNITY_EVAL_CLAIMS } from './native-consumer-manifest/community-eval-claims.mts'
import { COMMUNITY_MANAGEMENT_CLAIMS } from './native-consumer-manifest/community-management-claims.mts'
import { COMMUNITY_NOTIFICATIONS_CLAIMS } from './native-consumer-manifest/community-notifications-claims.mts'
import { COMMUNITY_ROWS_CLAIMS } from './native-consumer-manifest/community-rows-claims.mts'
import { COMMUNITY_SLOT_CLAIMS } from './native-consumer-manifest/community-slot-claims.mts'
import { COMMUNITY_TOOLS_CLAIMS } from './native-consumer-manifest/community-tools-claims.mts'
import { COMMUNITY_TRANSPARENCY_CLAIMS } from './native-consumer-manifest/community-transparency-claims.mts'
import { COMPOSITION_CLAIMS } from './native-consumer-manifest/composition-claims.mts'
import { CONFIGURATION_CLAIMS } from './native-consumer-manifest/configuration-claims.mts'
import { COPYRIGHT_CLAIMS } from './native-consumer-manifest/copyright-claims.mts'
import { COPYRIGHT_NOTIFICATIONS_CLAIMS } from './native-consumer-manifest/copyright-notifications-claims.mts'
import { CREDENTIALS_CLAIMS } from './native-consumer-manifest/credentials-claims.mts'
import { DESIGN_CLAIMS } from './native-consumer-manifest/design-claims.mts'
import { DESKTOP_CLAIMS } from './native-consumer-manifest/desktop-claims.mts'
import { DESKTOP_BROWSING_CLAIMS } from './native-consumer-manifest/desktop-browsing-claims.mts'
import { DIALOGS_CLAIMS } from './native-consumer-manifest/dialogs-claims.mts'
import { DIRECT_MESSAGE_CLAIMS } from './native-consumer-manifest/direct-message-claims.mts'
import { DISPUTES_CLAIMS } from './native-consumer-manifest/disputes-claims.mts'
import { DOTNET_SETTINGS_CLAIMS } from './native-consumer-manifest/dotnet-settings-claims.mts'
import { EMPTY_STATES_CLAIMS } from './native-consumer-manifest/empty-states-claims.mts'
import { EXPERIENCE_CLAIMS } from './native-consumer-manifest/experience-claims.mts'
import { EXPERIENCE_FORM_CLAIMS } from './native-consumer-manifest/experience-form-claims.mts'
import { GROWTH_CLAIMS } from './native-consumer-manifest/growth-claims.mts'
import { HOUSEHOLDS_CLAIMS } from './native-consumer-manifest/households-claims.mts'
import { IMPORTS_CLAIMS } from './native-consumer-manifest/imports-claims.mts'
import { INFRASTRUCTURE_CLAIMS } from './native-consumer-manifest/infrastructure-claims.mts'
import { INTEGRITY_CLAIMS } from './native-consumer-manifest/integrity-claims.mts'
import { INTENTS_MEDIA_CLAIMS } from './native-consumer-manifest/intents-media-claims.mts'
import { INTENTS_SOCIAL_CLAIMS } from './native-consumer-manifest/intents-social-claims.mts'
import { INTENTS_TOOLS_CLAIMS } from './native-consumer-manifest/intents-tools-claims.mts'
import { LANDING_PAGES_CLAIMS } from './native-consumer-manifest/landing-pages-claims.mts'
import { MCP_CLAIMS } from './native-consumer-manifest/mcp-claims.mts'
import { MEDIA_CLAIMS } from './native-consumer-manifest/media-claims.mts'
import { MEMBER_APPEALS_CLAIMS } from './native-consumer-manifest/member-appeals-claims.mts'
import { MEMBERSHIP_CLAIMS } from './native-consumer-manifest/membership-claims.mts'
import { MODERATION_CLAIMS } from './native-consumer-manifest/moderation-claims.mts'
import { NAVIGATION_CLAIMS } from './native-consumer-manifest/navigation-claims.mts'
import { NOTIFICATIONS_CLAIMS } from './native-consumer-manifest/notifications-claims.mts'
import { POSTS_CLAIMS } from './native-consumer-manifest/posts-claims.mts'
import { REAUTHENTICATION_CLAIMS } from './native-consumer-manifest/reauthentication-claims.mts'
import { REPORTS_CLAIMS } from './native-consumer-manifest/reports-claims.mts'
import { REVIEW_QUEUE_CLAIMS } from './native-consumer-manifest/review-queue-claims.mts'
import { REWARDS_CLAIMS } from './native-consumer-manifest/rewards-claims.mts'
import { ROUTE_STATUS_CLAIMS } from './native-consumer-manifest/route-status-claims.mts'
import { ROUTE_SURFACE_CLAIMS } from './native-consumer-manifest/route-surface-claims.mts'
import { ROUTES_CLAIMS } from './native-consumer-manifest/routes-claims.mts'
import { ROUTES_ACCOUNT_CLAIMS } from './native-consumer-manifest/routes-account-claims.mts'
import { ROUTES_CONTENT_CLAIMS } from './native-consumer-manifest/routes-content-claims.mts'
import { ROUTES_DISCOVERY_CLAIMS } from './native-consumer-manifest/routes-discovery-claims.mts'
import { ROUTES_ENGINEERING_CLAIMS } from './native-consumer-manifest/routes-engineering-claims.mts'
import { ROUTES_LIBRARY_CLAIMS } from './native-consumer-manifest/routes-library-claims.mts'
import { ROUTES_STAFF_CLAIMS } from './native-consumer-manifest/routes-staff-claims.mts'
import { SETTINGS_CLAIMS } from './native-consumer-manifest/settings-claims.mts'
import { SOCIAL_CLAIMS } from './native-consumer-manifest/social-claims.mts'
import { SPENDING_CLAIMS } from './native-consumer-manifest/spending-claims.mts'
import { STAFF_CLAIMS } from './native-consumer-manifest/staff-claims.mts'
import { SWIFT_COMMUNITY_TOOLS_CLAIMS } from './native-consumer-manifest/swift-community-tools-claims.mts'
import { SWIFT_SETTINGS_CLAIMS } from './native-consumer-manifest/swift-settings-claims.mts'
import { TAGS_CLAIMS } from './native-consumer-manifest/tags-claims.mts'
import { TAXONOMY_CLAIMS } from './native-consumer-manifest/taxonomy-claims.mts'
import { TOPICS_CLAIMS } from './native-consumer-manifest/topics-claims.mts'
import type { NativeConsumerManifestEntry } from './native-consumer-manifest/types.mts'

export type {
  NativeConsumer,
  NativeConsumerManifestEntry,
} from './native-consumer-manifest/types.mts'

// Insert new keys in their product area's sorted list. Register only new areas here.
const areas: readonly (readonly NativeConsumerManifestEntry[])[] = [
  ACCESS_CLAIMS,
  ACCOUNT_CLAIMS,
  ANDROID_CLAIMS,
  APPEALS_CLAIMS,
  BOOKMARKS_CLAIMS,
  CHAT_CLAIMS,
  COMMENTS_CLAIMS,
  COMMON_CLAIMS,
  COMMUNITY_ACTIONS_CLAIMS,
  COMMUNITY_EVAL_CLAIMS,
  COMMUNITY_MANAGEMENT_CLAIMS,
  COMMUNITY_NOTIFICATIONS_CLAIMS,
  COMMUNITY_ROWS_CLAIMS,
  COMMUNITY_SLOT_CLAIMS,
  COMMUNITY_TOOLS_CLAIMS,
  COMMUNITY_TRANSPARENCY_CLAIMS,
  COMPOSITION_CLAIMS,
  CONFIGURATION_CLAIMS,
  COPYRIGHT_CLAIMS,
  COPYRIGHT_NOTIFICATIONS_CLAIMS,
  CREDENTIALS_CLAIMS,
  DESIGN_CLAIMS,
  DESKTOP_CLAIMS,
  DESKTOP_BROWSING_CLAIMS,
  DIALOGS_CLAIMS,
  DIRECT_MESSAGE_CLAIMS,
  DISPUTES_CLAIMS,
  DOTNET_SETTINGS_CLAIMS,
  EMPTY_STATES_CLAIMS,
  EXPERIENCE_CLAIMS,
  EXPERIENCE_FORM_CLAIMS,
  GROWTH_CLAIMS,
  HOUSEHOLDS_CLAIMS,
  IMPORTS_CLAIMS,
  INFRASTRUCTURE_CLAIMS,
  INTEGRITY_CLAIMS,
  INTENTS_MEDIA_CLAIMS,
  INTENTS_SOCIAL_CLAIMS,
  INTENTS_TOOLS_CLAIMS,
  LANDING_PAGES_CLAIMS,
  MCP_CLAIMS,
  MEDIA_CLAIMS,
  MEMBER_APPEALS_CLAIMS,
  MEMBERSHIP_CLAIMS,
  MODERATION_CLAIMS,
  NAVIGATION_CLAIMS,
  NOTIFICATIONS_CLAIMS,
  POSTS_CLAIMS,
  REAUTHENTICATION_CLAIMS,
  REPORTS_CLAIMS,
  REVIEW_QUEUE_CLAIMS,
  REWARDS_CLAIMS,
  ROUTE_STATUS_CLAIMS,
  ROUTE_SURFACE_CLAIMS,
  ROUTES_CLAIMS,
  ROUTES_ACCOUNT_CLAIMS,
  ROUTES_CONTENT_CLAIMS,
  ROUTES_DISCOVERY_CLAIMS,
  ROUTES_ENGINEERING_CLAIMS,
  ROUTES_LIBRARY_CLAIMS,
  ROUTES_STAFF_CLAIMS,
  SETTINGS_CLAIMS,
  SOCIAL_CLAIMS,
  SPENDING_CLAIMS,
  STAFF_CLAIMS,
  SWIFT_COMMUNITY_TOOLS_CLAIMS,
  SWIFT_SETTINGS_CLAIMS,
  TAGS_CLAIMS,
  TAXONOMY_CLAIMS,
  TOPICS_CLAIMS,
]

export const NATIVE_CONSUMER_MANIFEST = areas.flat().toSorted(compareManifestEntries)

function compareManifestEntries(
  left: NativeConsumerManifestEntry,
  right: NativeConsumerManifestEntry,
): number {
  return left.key < right.key ? -1 : left.key > right.key ? 1 : 0
}
