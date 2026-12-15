import { DynamicConfig } from '@data-stores/valkey'
import { getBoundedPositiveIntegerField } from 'valkyries/dynamic-config'

const defaultFields = {
  removal_batch_size: 1000,
  email_bloom_batch_size: 10000,
  bloom_batch_size: 10000,
  blocklist_bloom_visibility_retries: 120,
}

/** Hard ceilings for the current runtime configuration contract. */
export const urlsDomainsBlacklistWorkMaxValues = {
  removal_batch_size: 5000,
  email_bloom_batch_size: 100000,
  bloom_batch_size: 100000,
  blocklist_bloom_visibility_retries: 1000,
}

export const urlsDomainsBlacklistWorkConfig = new DynamicConfig({
  key: 'urls-domains-blacklist-work-config',
  fieldTypes: {
    removal_batch_size: 'number',
    email_bloom_batch_size: 'number',
    bloom_batch_size: 'number',
    blocklist_bloom_visibility_retries: 'number',
  },
  defaultFields,
})

export function getUrlsDomainsBlacklistWorkLimit(field: keyof typeof defaultFields): number {
  return getBoundedPositiveIntegerField(urlsDomainsBlacklistWorkConfig, field, {
    defaultValue: defaultFields[field],
    maxValue: urlsDomainsBlacklistWorkMaxValues[field],
  })
}
