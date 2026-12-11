import { DynamicConfig } from '@data-stores/valkey'
import { getBoundedPositiveIntegerField } from 'valkyries/dynamic-config'

export const MIN_BAN_EMBEDDING_HISTORY_ROW_BUDGET = 9

const defaultFields = {
  embedded_first_posts_chunk_size: 1000,
  recovery_page_size: 100,
  summary_email_batch_size: 250,
  member_metric_invalidation_page_size: 500,
  lift_all_active_ban_limit: 100,
  ban_embedding_history_row_budget: 64,
}

/** Hard ceilings for the current runtime configuration contract. */
export const communitiesWorkMaxValues = {
  embedded_first_posts_chunk_size: 10000,
  recovery_page_size: 1000,
  summary_email_batch_size: 2500,
  member_metric_invalidation_page_size: 5000,
  lift_all_active_ban_limit: 500,
  ban_embedding_history_row_budget: 256,
}

export const communitiesWorkConfig = new DynamicConfig({
  key: 'communities-work-config',
  fieldTypes: {
    embedded_first_posts_chunk_size: 'number',
    recovery_page_size: 'number',
    summary_email_batch_size: 'number',
    member_metric_invalidation_page_size: 'number',
    lift_all_active_ban_limit: 'number',
    ban_embedding_history_row_budget: 'number',
  },
  defaultFields,
})

export function getCommunitiesWorkLimit(field: keyof typeof defaultFields): number {
  return getBoundedPositiveIntegerField(communitiesWorkConfig, field, {
    defaultValue: defaultFields[field],
    maxValue: communitiesWorkMaxValues[field],
  })
}
