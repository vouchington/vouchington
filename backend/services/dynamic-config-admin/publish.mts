import {
  pickDeclaredFields,
  readSavedDynamicConfigFields,
} from '@data-stores/valkey-core/saved-dynamic-config'
import type { DynamicConfigFields, DynamicConfigRegistryEntry } from '@vouchington/dynamic-config'

const MAX_PUBLISH_ATTEMPTS = 3

export class DynamicConfigNotApplied extends Error {
  constructor(cause: unknown) {
    super('Setting saved but not in effect yet', { cause })
  }
}

/**
 * Copies saved values to Valkey, then reads them again. Two saves can reach Valkey in the opposite
 * order to their commits, and the one that arrives last then finds and sends the newer value.
 */
export async function publishSavedFields(
  entry: DynamicConfigRegistryEntry,
  values: DynamicConfigFields,
  attemptsLeft = MAX_PUBLISH_ATTEMPTS,
): Promise<void> {
  if (attemptsLeft === 0) {
    throw new Error(`Saved values of ${entry.namespace} kept changing while they were copied`)
  }
  const names = new Set(Object.keys(values))
  if (!names.size) return
  await entry.config.setFields(values)
  const saved = await readSavedDynamicConfigFields(entry.config.key)
  const latest = pickSavedFields(entry, saved, names)
  if (Object.entries(latest).some(([name, value]) => value !== values[name])) {
    await publishSavedFields(entry, latest, attemptsLeft - 1)
  }
}

/** The named fields that have a saved value. A default is never copied to Valkey. */
export function pickSavedFields(
  entry: DynamicConfigRegistryEntry,
  saved: Record<string, unknown>,
  names: ReadonlySet<string>,
): DynamicConfigFields {
  const declared = pickDeclaredFields(entry.config, saved)
  return Object.fromEntries(Object.entries(declared).filter(([name]) => names.has(name)))
}

/**
 * Sends the saved values again, for example after Valkey failed during a save. A value that equals
 * the one in effect is sent too: Valkey may hold nothing for it, and a later default would replace it.
 */
export async function repairPublishedFields(entry: DynamicConfigRegistryEntry): Promise<void> {
  const saved = await readSavedDynamicConfigFields(entry.config.key)
  await publishSavedFields(entry, pickDeclaredFields(entry.config, saved))
}
