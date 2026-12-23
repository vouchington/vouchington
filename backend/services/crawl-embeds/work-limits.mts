import { DynamicConfig } from '@data-stores/valkey'
import { getBoundedPositiveIntegerField } from 'valkyries/dynamic-config'

const defaultFields = {
  backfill_batch_size: 500,
  backfill_max_rows_per_run: 20_000,
}

/** Hard ceilings for the current runtime configuration contract. */
export const crawlEmbedsWorkMaxValues = {
  backfill_batch_size: 5000,
  backfill_max_rows_per_run: 100_000,
}

export const crawlEmbedsWorkConfig = new DynamicConfig({
  key: 'crawl-embeds-work-config',
  fieldTypes: {
    backfill_batch_size: 'number',
    backfill_max_rows_per_run: 'number',
  },
  defaultFields,
})

export function getCrawlEmbedsWorkLimit(field: keyof typeof defaultFields): number {
  return getBoundedPositiveIntegerField(crawlEmbedsWorkConfig, field, {
    defaultValue: defaultFields[field],
    maxValue: crawlEmbedsWorkMaxValues[field],
  })
}
