import { createHash } from 'node:crypto'
import { DynamicConfig } from '@data-stores/valkey'
import { dynamicConfigPrimaryValkeyClient } from '@data-stores/valkey/clients'
import { loadScript, registerScript } from '@data-stores/valkey/scripts'
import type { DynamicConfigRegistryEntry, DynamicConfigFields } from '@vouchington/dynamic-config'

const saveIfCurrent = registerScript(loadScript('save-config-if-current.lua', import.meta.url))

export class ConfigConflictError extends Error {}

export function conditionalConfigSave(
  { config }: DynamicConfigRegistryEntry,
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
  if (!(config instanceof DynamicConfig)) throw new Error('Expected a registered dynamic config')
  const expected = config.stringifyField(config.fieldTypes[field]!, value)
  return async (updates: DynamicConfigFields) => {
    const args = [field, expected]
    const pairs = Object.entries(updates)
    for (const [name, next] of pairs) {
      args.push(name, config.stringifyField(config.fieldTypes[name]!, next))
    }
    const saved = await dynamicConfigPrimaryValkeyClient.invokeScript(saveIfCurrent, {
      keys: [config.key],
      args,
    })
    if (saved !== 1) throw new ConfigConflictError()
    // Match DynamicConfig.setFields' read-after-write behavior without a second write.
    for (const [name, next] of pairs) config.fields.set(name, next)
  }
}
