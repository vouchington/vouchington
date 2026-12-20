import { dynamicConfigPrimaryValkeyClient } from '@data-stores/valkey/clients'
import { DynamicConfig } from '@data-stores/valkey'
import { createHash } from 'node:crypto'
import type { DynamicConfigRegistryEntry, DynamicConfigFields } from '@vouchington/dynamic-config'

export class ConfigConflictError extends Error {}

export async function checkSavePrecondition(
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
