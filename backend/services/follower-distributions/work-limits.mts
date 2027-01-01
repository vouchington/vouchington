import { DynamicConfig } from '@data-stores/valkey'
import { getBoundedPositiveIntegerField } from 'valkyries/dynamic-config'

const defaultFields = {
  shares_rss_entries: 20,
  shares_page_scan_limit: 10_000,
  backfill_batch_size: 500,
  recipient_chunk_size: 500,
}

/** Hard ceilings for the current runtime configuration contract. */
export const followerDistributionsWorkMaxValues = {
  shares_rss_entries: 25,
  shares_page_scan_limit: 20_000,
  backfill_batch_size: 5000,
  recipient_chunk_size: 5000,
}

export const followerDistributionsWorkConfig = new DynamicConfig({
  key: 'follower-distributions-work-config',
  fieldTypes: {
    shares_rss_entries: 'number',
    shares_page_scan_limit: 'number',
    backfill_batch_size: 'number',
    recipient_chunk_size: 'number',
  },
  defaultFields,
})

export function getFollowerDistributionsWorkLimit(field: keyof typeof defaultFields): number {
  return getBoundedPositiveIntegerField(followerDistributionsWorkConfig, field, {
    defaultValue: defaultFields[field],
    maxValue: followerDistributionsWorkMaxValues[field],
  })
}
