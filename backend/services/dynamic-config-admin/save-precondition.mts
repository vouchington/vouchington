import { reserveIdempotencyKey, releaseIdempotencyKey } from '@data-stores/valkey/idempotency-key'
import { dynamicConfigPrimaryValkeyClient } from '@data-stores/valkey/clients'
import { DynamicConfig } from '@data-stores/valkey'
import { createHash } from 'node:crypto'
import type { DynamicConfigRegistryEntry, DynamicConfigFields } from '@vouchington/dynamic-config'

export class ConfigConflictError extends Error {}

async function checkSavePrecondition(
  entry: DynamicConfigRegistryEntry,
  previous: DynamicConfigFields,
  changes: Record<string, unknown>,
  ifMatch: string,
) {
  const fields = Object.keys(changes)
  const field = fields[0]
  if (fields.length !== 1 || !field || !Object.hasOwn(previous, field))
    throw new ConfigConflictError()
  const value = previous[field]!
  if (ifMatch !== `"${createHash('sha256').update(JSON.stringify(value)).digest('hex')}"`)
    throw new ConfigConflictError()
  const stored = await dynamicConfigPrimaryValkeyClient.hget(entry.config.key, field)
  if (
    !(entry.config instanceof DynamicConfig) ||
    stored?.toString() !== entry.config.stringifyField(entry.config.fieldTypes[field]!, value)
  ) {
    throw new ConfigConflictError()
  }
}

// Cover the bounded audit write and Valkey update, expiring if the process crashes.
const SAVE_LEASE_SECONDS = 90

export async function reserveConfigSave(entry: DynamicConfigRegistryEntry) {
  const key = `admin-save:${entry.config.key}`
  const options = { client: dynamicConfigPrimaryValkeyClient }
  const reservation = await reserveIdempotencyKey(key, SAVE_LEASE_SECONDS, options)
  if (reservation.state !== 'reserved') throw new ConfigConflictError()
  return {
    checkPrecondition(
      previous: DynamicConfigFields,
      changes: Record<string, unknown>,
      ifMatch: string,
    ) {
      return checkSavePrecondition(entry, previous, changes, ifMatch)
    },
    async [Symbol.asyncDispose]() {
      await releaseIdempotencyKey(key, reservation.token, options)
    },
  }
}
