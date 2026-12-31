import { DynamicConfig } from '@data-stores/valkey'
import { getBoundedPositiveIntegerField } from 'valkyries/dynamic-config'

const defaultFields = {
  alias_resolution_batch_size: 1000,
  // Match a compact news page. Even an all-read window probes source visibility and read relations.
  unread_candidate_limit: 25,
}

/** Hard ceilings for the current runtime configuration contract. */
export const entityRelationsWorkMaxValues = {
  alias_resolution_batch_size: 10000,
  unread_candidate_limit: 25,
}

export const entityRelationsWorkConfig = new DynamicConfig({
  key: 'entity-relations-work-config',
  fieldTypes: {
    alias_resolution_batch_size: 'number',
    unread_candidate_limit: 'number',
  },
  defaultFields,
})

export function getEntityRelationsWorkLimit(field: keyof typeof defaultFields): number {
  return getBoundedPositiveIntegerField(entityRelationsWorkConfig, field, {
    defaultValue: defaultFields[field],
    maxValue: entityRelationsWorkMaxValues[field],
  })
}
