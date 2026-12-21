import { DynamicConfig } from '@data-stores/valkey'
import { getNotificationRecipientDispatchPageLimit } from '@queues/notifications/enqueues/page-limits'
import { getBoundedPositiveIntegerField } from 'valkyries/dynamic-config'

/** The most rows the unread summary page lists; the unread count cap never goes below it. */
export const UNREAD_SUMMARY_MAX_PAGE_SIZE = 20

const defaultFields = {
  community_digest_recipient_batch_size: 250,
  community_digest_windows_per_run: 25,
  reconcile_batch_size: 500,
  reconcile_recipient_page_size: 5000,
  content_visibility_page_size: 500,
  push_intent_recovery_page_size: 100,
  post_proof_expiry_page_size: 100,
  mark_all_read_page_size: 100,
  mod_internal_participant_read_limit: 50,
  unread_count_cap: 99,
  unread_poll_interval_seconds: 60,
}

/** Hard ceilings for the current runtime configuration contract. */
export const notificationsWorkMaxValues = {
  community_digest_recipient_batch_size: 2500,
  community_digest_windows_per_run: 1000,
  reconcile_batch_size: 5000,
  reconcile_recipient_page_size: 50_000,
  content_visibility_page_size: 5000,
  push_intent_recovery_page_size: 1000,
  post_proof_expiry_page_size: 100,
  mark_all_read_page_size: 1000,
  mod_internal_participant_read_limit: 500,
  unread_count_cap: 1000,
  unread_poll_interval_seconds: 3600,
}

/**
 * A capped count must mean more unread rows than one summary page can list, so the client can trust
 * that a capped inbox still holds rows past the page after it removes every listed one.
 */
export const notificationsWorkMinValues = {
  unread_count_cap: UNREAD_SUMMARY_MAX_PAGE_SIZE,
  unread_poll_interval_seconds: 30,
}

export const notificationsWorkConfig = new DynamicConfig({
  key: 'notifications-work-config',
  fieldTypes: {
    community_digest_recipient_batch_size: 'number',
    community_digest_windows_per_run: 'number',
    reconcile_batch_size: 'number',
    reconcile_recipient_page_size: 'number',
    content_visibility_page_size: 'number',
    push_intent_recovery_page_size: 'number',
    post_proof_expiry_page_size: 'number',
    mark_all_read_page_size: 'number',
    mod_internal_participant_read_limit: 'number',
    unread_count_cap: 'number',
    unread_poll_interval_seconds: 'number',
  },
  defaultFields,
})

export function getNotificationsWorkLimit(field: keyof typeof defaultFields): number {
  const value = getBoundedPositiveIntegerField(notificationsWorkConfig, field, {
    defaultValue: defaultFields[field],
    maxValue: notificationsWorkMaxValues[field],
  })
  if (field === 'unread_poll_interval_seconds')
    return Math.max(notificationsWorkMinValues.unread_poll_interval_seconds, value)
  return field === 'unread_count_cap'
    ? Math.max(notificationsWorkMinValues.unread_count_cap, value)
    : value
}

/** Visibility pages honor the smaller configured recipient/dispatcher bound as settings change. */
export function getContentVisibilityPageLimit(): number {
  return Math.min(
    getNotificationsWorkLimit('content_visibility_page_size'),
    getNotificationsWorkLimit('reconcile_recipient_page_size'),
    getNotificationRecipientDispatchPageLimit(),
  )
}
