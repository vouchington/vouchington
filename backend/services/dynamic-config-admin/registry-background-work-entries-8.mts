import {
  moderationAnalyticsWorkConfig,
  moderationAnalyticsWorkMaxValues,
} from '@services/moderation-analytics/work-limits'
import { defineBoundedWorkNamespace } from './registry-bounded-work-entry.mts'
import {
  userDeletionsWorkConfig,
  userDeletionsWorkMaxValues,
} from '@services/user-deletions/work-limits'
import {
  engagementEmailsWorkConfig,
  engagementEmailsWorkMaxValues,
} from '@services/engagement-emails/work-limits'
import {
  recommendedTopicsWorkConfig,
  recommendedTopicsWorkMaxValues,
} from '@services/recommended-topics/work-limits'
import {
  recommendedRssFeedsWorkConfig,
  recommendedRssFeedsWorkMaxValues,
} from '@services/recommended-rss-feeds/work-limits'
import { stripeWorkConfig, stripeWorkMaxValues } from '@services/stripe/work-limits'

export const backgroundWorkRegistryEntries8 = {
  'user-deletions-work-config': defineBoundedWorkNamespace({
    namespace: 'user-deletions-work-config',
    config: userDeletionsWorkConfig,
    label: 'User deletions',
    maxValues: userDeletionsWorkMaxValues,
    descriptions: {
      dispatch_timeout_minutes: 'Dispatch timeout minutes before background recovery.',
      processing_timeout_minutes: 'Processing timeout minutes before background recovery.',
      batch_size: 'Batch size for user deletions processing.',
      lifecycle_recovery_batch_size: 'Lifecycle recovery batch size for user deletions processing.',
      straggler_ballot_batch_size:
        'Maximum inspected users and deleted ballots per ballot sweep tick.',
    },
  }),
  'engagement-emails-work-config': defineBoundedWorkNamespace({
    namespace: 'engagement-emails-work-config',
    config: engagementEmailsWorkConfig,
    label: 'Engagement emails',
    maxValues: engagementEmailsWorkMaxValues,
    descriptions: {
      dispatch_batch_size: 'Dispatch batch size for engagement emails processing.',
    },
  }),
  'recommended-topics-work-config': defineBoundedWorkNamespace({
    namespace: 'recommended-topics-work-config',
    config: recommendedTopicsWorkConfig,
    label: 'Recommended topics',
    maxValues: recommendedTopicsWorkMaxValues,
    descriptions: {
      candidate_page_size: 'Candidate page size for recommended topics processing.',
      vote_history_window:
        'Newest post votes a viewer contributes to recommended topics, before keeping the latest vote per post.',
    },
  }),
  'recommended-rss-feeds-work-config': defineBoundedWorkNamespace({
    namespace: 'recommended-rss-feeds-work-config',
    config: recommendedRssFeedsWorkConfig,
    label: 'Recommended RSS feeds',
    maxValues: recommendedRssFeedsWorkMaxValues,
    descriptions: {
      collaborative_viewer_feed_limit:
        'Newest feeds the viewer follows that seed collaborative RSS feed recommendations.',
      collaborative_co_follower_limit:
        'Newest co-followers read per seed feed for collaborative RSS feed recommendations.',
      collaborative_co_follower_feed_limit:
        'Newest follows read per co-follower for collaborative RSS feed recommendations.',
      friends_followed_user_limit:
        'Newest accounts the viewer follows that seed friend RSS feed recommendations.',
      friends_user_feed_limit:
        'Newest RSS feed follows read per followed account for friend RSS feed recommendations.',
      topic_followed_topic_limit:
        'Newest topics the viewer follows that seed topic RSS feed recommendations.',
    },
  }),
  'stripe-work-config': defineBoundedWorkNamespace({
    namespace: 'stripe-work-config',
    config: stripeWorkConfig,
    label: 'Stripe',
    maxValues: stripeWorkMaxValues,
    descriptions: {
      dispatch_timeout_minutes: 'Dispatch timeout minutes before background recovery.',
      processing_timeout_minutes: 'Processing timeout minutes before background recovery.',
      recovery_batch_size: 'Recovery batch size for stripe processing.',
    },
  }),
  'moderation-analytics-work-config': defineBoundedWorkNamespace({
    namespace: 'moderation-analytics-work-config',
    config: moderationAnalyticsWorkConfig,
    label: 'Moderation analytics',
    maxValues: moderationAnalyticsWorkMaxValues,
    descriptions: {
      leaderboard_page_size: 'Moderators included in the activity leaderboard.',
      transparency_release_batch_days:
        'Closed UTC days grouped from source rows in one transparency release statement.',
      transparency_release_lookback_days:
        'Newest closed UTC days the daily transparency release recomputes from source rows.',
      transparency_release_max_batches_per_run:
        'Maximum release statements one transparency release job runs.',
    },
  }),
}
