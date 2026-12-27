import { REPORT_REASON_LABEL_KEYS } from '@/lib/i18n/code-labels/report-reason'
import type { createTranslator, MessageKey } from '@ts-shared/ui-messages'
import type { ModeratorActionType } from '@ts-shared/utils/moderation-catalogs'
import type { ModerationTransparencyMetric } from '@/types/moderation-analytics'

type Translate = ReturnType<typeof createTranslator>

const METRIC_LABEL_KEYS: Record<ModerationTransparencyMetric, MessageKey> = {
  appeals: 'extracted.moderationAnalytics.moderationTransparencyPanel.appeals_3ff7e7d5',
  automated_moderation:
    'extracted.moderationAnalytics.moderationTransparencyPanel.automatedModeration_0b1d4f1f',
  moderation_actions:
    'extracted.moderationAnalytics.moderationTransparencyPanel.moderationActions_6962f511',
  reports: 'extracted.moderationAnalytics.moderationTransparencyPanel.reports_dacca3cb',
}

const MODERATOR_ACTION_LABEL_KEYS: Record<ModeratorActionType, MessageKey> = {
  activate_restriction:
    'extracted.moderationAnalytics.moderationTransparencyPanel.activateRestriction_2f9a4f31',
  agent_moderation_vote_delete: 'moderation.staffActions.agent_moderation_vote_delete',
  agent_moderation_vote_set: 'moderation.staffActions.agent_moderation_vote_set',
  appeal_resolution_draft_rerun: 'moderation.staffActions.appeal_resolution_draft_rerun',
  approve: 'extracted.moderationAnalytics.moderationTransparencyPanel.approve_3a8e5c42',
  article_sync_run: 'moderation.staffActions.article_sync_run',
  backfill_run: 'moderation.staffActions.backfill_run',
  ban: 'extracted.moderationAnalytics.moderationTransparencyPanel.ban_4b7d6e53',
  change_role: 'extracted.moderationAnalytics.moderationTransparencyPanel.changeRole_5c6f7a64',
  crawler_create: 'moderation.staffActions.crawler_create',
  crawler_delete: 'moderation.staffActions.crawler_delete',
  crawler_update: 'moderation.staffActions.crawler_update',
  dismiss_appeal:
    'extracted.moderationAnalytics.moderationTransparencyPanel.dismissAppeal_6d5e8b75',
  dismiss_report:
    'extracted.moderationAnalytics.moderationTransparencyPanel.dismissReport_7e4f9c86',
  dispute_resolution_draft_rerun: 'moderation.staffActions.dispute_resolution_draft_rerun',
  hold: 'extracted.moderationAnalytics.moderationTransparencyPanel.hold_a6d31f8e',
  import_batch_create: 'moderation.staffActions.import_batch_create',
  lift_ban: 'extracted.moderationAnalytics.moderationTransparencyPanel.liftBan_8f3a1d97',
  lift_restriction:
    'extracted.moderationAnalytics.moderationTransparencyPanel.liftRestriction_9a2b4e18',
  lock: 'extracted.moderationAnalytics.moderationTransparencyPanel.lock_1b3c5f29',
  mod_note_delete: 'moderation.staffActions.mod_note_delete',
  oauth_client_unverify: 'moderation.staffActions.oauth_client_unverify',
  oauth_client_verify: 'moderation.staffActions.oauth_client_verify',
  pin: 'extracted.moderationAnalytics.moderationTransparencyPanel.pin_2c4d6a30',
  preservation_hold_place: 'moderation.staffActions.preservation_hold_place',
  preservation_hold_release: 'moderation.staffActions.preservation_hold_release',
  queue_pause: 'moderation.staffActions.queue_pause',
  queue_resume: 'moderation.staffActions.queue_resume',
  queue_retry_failed: 'moderation.staffActions.queue_retry_failed',
  reject: 'extracted.moderationAnalytics.moderationTransparencyPanel.reject_3d5e7b41',
  remove: 'extracted.moderationAnalytics.moderationTransparencyPanel.remove_4e6f8c52',
  remove_member: 'extracted.moderationAnalytics.moderationTransparencyPanel.removeMember_5f7a9d63',
  report_claim: 'moderation.staffActions.report_claim',
  report_deescalate: 'moderation.staffActions.report_deescalate',
  report_escalate: 'moderation.staffActions.report_escalate',
  report_integrity_flag_review: 'moderation.staffActions.report_integrity_flag_review',
  report_integrity_penalty_apply: 'moderation.staffActions.report_integrity_penalty_apply',
  report_integrity_penalty_review: 'moderation.staffActions.report_integrity_penalty_review',
  report_integrity_penalty_revoke: 'moderation.staffActions.report_integrity_penalty_revoke',
  report_judgement_rerun: 'moderation.staffActions.report_judgement_rerun',
  report_unclaim: 'moderation.staffActions.report_unclaim',
  resolve_appeal:
    'extracted.moderationAnalytics.moderationTransparencyPanel.resolveAppeal_6a8b1e74',
  resolve_report:
    'extracted.moderationAnalytics.moderationTransparencyPanel.resolveReport_7b9c2f85',
  rss_category_assign: 'moderation.staffActions.rss_category_assign',
  rss_category_reject: 'moderation.staffActions.rss_category_reject',
  rss_category_unreject: 'moderation.staffActions.rss_category_unreject',
  scheduled_job_run: 'moderation.staffActions.scheduled_job_run',
  story_item_add: 'moderation.staffActions.story_item_add',
  story_item_remove: 'moderation.staffActions.story_item_remove',
  story_official_item_set: 'moderation.staffActions.story_official_item_set',
  story_rename: 'moderation.staffActions.story_rename',
  stripe_purchase_collision_review_dispose:
    'moderation.staffActions.stripe_purchase_collision_review_dispose',
  suspend: 'extracted.moderationAnalytics.moderationTransparencyPanel.suspend_8c1d3a96',
  topic_claim_reject: 'moderation.staffActions.topic_claim_reject',
  topic_claim_revoke: 'moderation.staffActions.topic_claim_revoke',
  topic_claim_verify: 'moderation.staffActions.topic_claim_verify',
  unlock: 'extracted.moderationAnalytics.moderationTransparencyPanel.unlock_ae3f5c28',
  unpin: 'extracted.moderationAnalytics.moderationTransparencyPanel.unpin_bf4a6d39',
  unsuspend: 'extracted.moderationAnalytics.moderationTransparencyPanel.unsuspend_c0b5e7a40',
  vote_weight_reset: 'moderation.staffActions.vote_weight_reset',
  vote_weight_set: 'moderation.staffActions.vote_weight_set',
  warn: 'extracted.moderationAnalytics.moderationTransparencyPanel.warn_d1c6f8b51',
}

const CATEGORY_LABEL_KEYS: Record<string, MessageKey> = {
  ...MODERATOR_ACTION_LABEL_KEYS,
  ...REPORT_REASON_LABEL_KEYS,
  accept: 'extracted.appeals.appealRow.accept_89713b9c',
  agent_moderation:
    'extracted.moderationAnalytics.moderationTransparencyPanel.agentModeration_3c1e8b62',
  community_ai: 'extracted.moderationAnalytics.moderationTransparencyPanel.communityAi_05e3ed5f',
  community_prompt:
    'extracted.moderationAnalytics.moderationTransparencyPanel.communityAi_05e3ed5f',
  deny: 'extracted.appeals.appealRow.deny_05a2d733',
  openai_omni:
    'extracted.moderationAnalytics.moderationTransparencyPanel.openAiModeration_4d2f9c73',
  post_clearance_reject:
    'extracted.moderationAnalytics.moderationTransparencyPanel.postClearanceRejection_5e3a1d84',
  reduce: 'extracted.appeals.appealRow.reduce_42412678',
  spam_detection:
    'extracted.moderationAnalytics.moderationTransparencyPanel.spamDetection_6f4b2e95',
}

const FALLBACK_LABEL_KEY: MessageKey = 'extracted.shared.reportReasonFieldset.other_f97e9da0'

export function moderationTransparencyMetricLabel(
  metric: ModerationTransparencyMetric,
  t: Translate,
) {
  const key = (METRIC_LABEL_KEYS as Partial<Record<string, MessageKey>>)[metric]
  return t(key ?? FALLBACK_LABEL_KEY)
}

export function moderatorActionLabel(actionType: ModeratorActionType, t: Translate) {
  const key = (MODERATOR_ACTION_LABEL_KEYS as Partial<Record<string, MessageKey>>)[actionType]
  return t(key ?? FALLBACK_LABEL_KEY)
}

/** A history entry's label, including returned-to-queue holds and staff operation phase/outcome. */
export function moderatorActionEntryLabel(
  action: { action_type: ModeratorActionType; metadata: Record<string, unknown> },
  t: Translate,
) {
  const baseLabel =
    action.action_type === 'hold' && action.metadata.returned_to_queue === true
      ? t('moderation.modlog.returnedToQueue')
      : moderatorActionLabel(action.action_type, t)
  if (action.metadata.phase === 'requested') {
    return t('moderation.modlog.operationRequested', { action: baseLabel })
  }
  if (action.metadata.phase === 'finished' && action.metadata.outcome === 'succeeded') {
    return t('moderation.modlog.operationSucceeded', { action: baseLabel })
  }
  if (action.metadata.phase === 'finished' && action.metadata.outcome === 'failed') {
    return t('moderation.modlog.operationFailed', { action: baseLabel })
  }
  return baseLabel
}

export function moderationTransparencyCategoryLabel(category: string, t: Translate) {
  return t(CATEGORY_LABEL_KEYS[category] ?? FALLBACK_LABEL_KEY)
}
