import { NOTIFICATIONS_POST_PROOF_EXPIRY_JOB } from '@queues/background/enqueues/post-proof-expiry-job'
import { NOTIFICATIONS_SYNC_MEDIA_REGISTRY_IMAGE_JOB } from '@queues/background/enqueues/sync-media-registry-image-job'
import { processPagedDispatcher } from '@data-stores/valkey-glide-mq/paged-dispatcher'
import { background } from '@queues/background/queues'
import {
  enqueueContinueReconcilePostNotifications,
  enqueueContinueReconcileRssFeedItemNotifications,
} from '@queues/notifications/enqueues'
import { NOTIFICATIONS_RECONCILE_COPYRIGHT_ACTION_JOBS } from '@queues/background/enqueues/notifications-copyright-action-jobs'
import { COPYRIGHT_ACTION_RECONCILE_STAGES } from '@queues/background/enqueues/notifications-domain'
import {
  backgroundHandler,
  backgroundDataHandler,
  backgroundSweepHandler,
} from '@queues/background/enqueues/define-handler'
import {
  NOTIFICATIONS_APPLY_COPYRIGHT_ACTION_JOB,
  NOTIFICATIONS_CONTENT_VISIBILITY_JOB,
  NOTIFICATIONS_MEMBERSHIP_VISIBILITY_JOB,
  NOTIFICATIONS_APPLY_MEDIA_REGISTRY_RECORD_JOB,
  NOTIFICATIONS_CHECK_COPYRIGHT_REVIEW_TARGET_JOB,
  NOTIFICATIONS_CONVERSATION_MESSAGE_JOB,
  NOTIFICATIONS_DELETE_JOB,
  NOTIFICATIONS_MARK_ALL_READ_JOB,
  NOTIFICATIONS_DELIVER_COPYRIGHT_NOTICE_JOB,
  NOTIFICATIONS_DELIVER_PUSH_INTENT_JOB,
  NOTIFICATIONS_DIGEST_DISPATCH_JOB,
  NOTIFICATIONS_DIGEST_SCHEDULE_TICK_JOB,
  NOTIFICATIONS_FOLLOW_JOB,
  NOTIFICATIONS_RECONCILE_COPYRIGHT_DELIVERY_JOB,
  NOTIFICATIONS_RECONCILE_DSA_JOB,
  NOTIFICATIONS_RECONCILE_MEDIA_REGISTRY_JOB,
  NOTIFICATIONS_RECONCILE_POST_JOB,
  NOTIFICATIONS_RECONCILE_PUSH_INTENTS_JOB,
  NOTIFICATIONS_RECONCILE_RSS_FEED_ITEM_JOB,
  NOTIFICATIONS_REFERRAL_CLICK_JOB,
  NOTIFICATIONS_REFERRAL_SIGNUP_JOB,
  NOTIFICATIONS_REPLAY_MEDIA_REGISTRY_JOB,
  NOTIFICATIONS_SUBMIT_DSA_JOB,
  NOTIFICATIONS_ADMIT_COPYRIGHT_CASE_PURGE_JOB,
} from '@queues/background/enqueues/notifications-jobs'
import * as processors from './processors.mts'
import { processPostProofExpiry } from './processors/post-proof-expiry.mts'
import { enqueueVisibilityContinuations } from './processors/visibility-continuations.mts'
import { processCommunityActivityDigestScheduleTick } from './processors/community-activity-digest-schedule.mts'
import { criticalModerationAlertHandlers } from './processors/critical-moderation-alert.mts'

export const notificationsHandlers = [
  ...criticalModerationAlertHandlers,
  backgroundDataHandler(NOTIFICATIONS_POST_PROOF_EXPIRY_JOB, processPostProofExpiry),
  backgroundHandler(NOTIFICATIONS_RECONCILE_POST_JOB, job =>
    processPagedDispatcher(job, {
      dispatcher: 'notifications',
      cursorKey: 'userId',
      target: background,
      targetName: 'background',
      readAndDispatch: async pageSize => {
        const result = await processors.processReconcilePostNotifications({ ...job.data, pageSize })
        await enqueueVisibilityContinuations(job.data, result)
        return {
          result,
          ...(result.nextAfterUserId
            ? {
                next: {
                  postId: job.data.postId,
                  changeId: job.data.changeId,
                  afterUserId: result.nextAfterUserId,
                },
              }
            : {}),
        }
      },
      enqueueNext: enqueueContinueReconcilePostNotifications,
    }),
  ),
  backgroundHandler(NOTIFICATIONS_RECONCILE_RSS_FEED_ITEM_JOB, job =>
    processPagedDispatcher(job, {
      dispatcher: 'notifications',
      cursorKey: 'userId',
      target: background,
      targetName: 'background',
      readAndDispatch: async pageSize => {
        const result = await processors.processReconcileRssFeedItemNotifications({
          ...job.data,
          pageSize,
        })
        await enqueueVisibilityContinuations(job.data, result)
        return {
          result,
          ...(result.nextAfterUserId
            ? {
                next: {
                  rssFeedItemId: job.data.rssFeedItemId,
                  changeId: job.data.changeId,
                  afterUserId: result.nextAfterUserId,
                },
              }
            : {}),
        }
      },
      enqueueNext: enqueueContinueReconcileRssFeedItemNotifications,
    }),
  ),
  backgroundDataHandler(
    NOTIFICATIONS_CONTENT_VISIBILITY_JOB,
    processors.processReconcileContentVisibility,
  ),
  backgroundDataHandler(
    NOTIFICATIONS_MEMBERSHIP_VISIBILITY_JOB,
    processors.processReconcileMembershipVisibility,
  ),
  backgroundDataHandler(
    NOTIFICATIONS_DELIVER_PUSH_INTENT_JOB,
    processors.processDeliverNotificationPushIntent,
  ),
  backgroundDataHandler(
    NOTIFICATIONS_RECONCILE_PUSH_INTENTS_JOB,
    processors.processReconcileNotificationPushIntents,
  ),
  backgroundDataHandler(NOTIFICATIONS_DELETE_JOB, processors.processDeleteNotification),
  backgroundDataHandler(
    NOTIFICATIONS_MARK_ALL_READ_JOB,
    processors.processMarkAllNotificationsRead,
  ),
  backgroundDataHandler(NOTIFICATIONS_FOLLOW_JOB, processors.processFollowNotification),
  backgroundDataHandler(
    NOTIFICATIONS_REFERRAL_SIGNUP_JOB,
    processors.processReferralSignupNotification,
  ),
  backgroundDataHandler(
    NOTIFICATIONS_REFERRAL_CLICK_JOB,
    processors.processReferralClickNotification,
  ),
  backgroundDataHandler(
    NOTIFICATIONS_CONVERSATION_MESSAGE_JOB,
    processors.processConversationMessageNotification,
  ),
  backgroundHandler(
    NOTIFICATIONS_DIGEST_DISPATCH_JOB,
    processors.processCommunityActivityDigestDispatch,
  ),
  backgroundDataHandler(
    NOTIFICATIONS_DIGEST_SCHEDULE_TICK_JOB,
    processCommunityActivityDigestScheduleTick,
  ),
  backgroundDataHandler(
    NOTIFICATIONS_DELIVER_COPYRIGHT_NOTICE_JOB,
    processors.processDeliverCopyrightNotice,
  ),
  backgroundDataHandler(
    NOTIFICATIONS_RECONCILE_COPYRIGHT_DELIVERY_JOB,
    processors.processReconcileCopyrightDeliveryIntents,
  ),
  backgroundDataHandler(
    NOTIFICATIONS_APPLY_COPYRIGHT_ACTION_JOB,
    processors.processApplyCopyrightAction,
  ),
  ...COPYRIGHT_ACTION_RECONCILE_STAGES.map(stage =>
    backgroundDataHandler(
      NOTIFICATIONS_RECONCILE_COPYRIGHT_ACTION_JOBS[stage],
      processors.copyrightActionReconcileProcessors[stage],
    ),
  ),
  backgroundSweepHandler(
    NOTIFICATIONS_CHECK_COPYRIGHT_REVIEW_TARGET_JOB,
    processors.processCheckCopyrightReviewTarget,
  ),
  backgroundHandler(
    NOTIFICATIONS_ADMIT_COPYRIGHT_CASE_PURGE_JOB,
    processors.processCopyrightCasePurgeAdmission,
  ),
  backgroundDataHandler(
    NOTIFICATIONS_SUBMIT_DSA_JOB,
    processors.processSubmitDsaStatementOfReasons,
  ),
  backgroundSweepHandler(
    NOTIFICATIONS_RECONCILE_DSA_JOB,
    processors.processReconcileDsaStatementSubmissions,
  ),
  backgroundDataHandler(
    NOTIFICATIONS_REPLAY_MEDIA_REGISTRY_JOB,
    processors.processReplayMediaDeliveryRegistry,
  ),
  backgroundDataHandler(
    NOTIFICATIONS_APPLY_MEDIA_REGISTRY_RECORD_JOB,
    processors.processApplyMediaDeliveryRegistryRecord,
  ),
  backgroundDataHandler(
    NOTIFICATIONS_SYNC_MEDIA_REGISTRY_IMAGE_JOB,
    processors.processSyncMediaDeliveryRegistryImage,
  ),
  backgroundDataHandler(
    NOTIFICATIONS_RECONCILE_MEDIA_REGISTRY_JOB,
    processors.processReconcileMediaDeliveryRegistry,
  ),
]
