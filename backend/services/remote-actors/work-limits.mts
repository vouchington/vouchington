import { DynamicConfig } from '@data-stores/valkey'
import { getBoundedPositiveIntegerField } from 'valkyries/dynamic-config'

const defaultFields = {
  follower_inbox_batch_size: 500,
  inbound_backlog_cap: 256,
}

/** Hard ceilings for the current runtime configuration contract. */
export const remoteActorsWorkMaxValues = {
  follower_inbox_batch_size: 5000,
  inbound_backlog_cap: 384,
}

export const remoteActorsWorkConfig = new DynamicConfig({
  key: 'remote-actors-work-config',
  fieldTypes: {
    follower_inbox_batch_size: 'number',
    inbound_backlog_cap: 'number',
  },
  defaultFields,
})

/**
 * An unchecked delivery is admitted only while the whole backlog, checked deliveries included, is
 * under half. The other half stays free for senders whose signature was checked on arrival, which
 * needs a recently fetched key.
 */
export function getInboundBacklogCap(isVerified: boolean): number {
  const cap = getRemoteActorsWorkLimit('inbound_backlog_cap')
  return isVerified ? cap : Math.max(1, Math.floor(cap / 2))
}

export function getRemoteActorsWorkLimit(field: keyof typeof defaultFields): number {
  return getBoundedPositiveIntegerField(remoteActorsWorkConfig, field, {
    defaultValue: defaultFields[field],
    maxValue: remoteActorsWorkMaxValues[field],
  })
}
