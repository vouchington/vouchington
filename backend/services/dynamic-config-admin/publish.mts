import {
  pickDeclaredFields,
  readSavedDynamicConfigFields,
} from '@data-stores/valkey-core/saved-dynamic-config'
import {
  normalizeFields,
  type DynamicConfigFields,
  type DynamicConfigRegistryEntry,
} from '@vouchington/dynamic-config'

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
  await entry.config.setFields(values)
  const names = Object.keys(values)
  const latest = await readFields(entry, names)
  if (names.some(name => latest[name] !== values[name])) {
    await publishSavedFields(entry, latest, attemptsLeft - 1)
  }
}

/** Sends saved values that this process does not have, for example after Valkey failed during a save. */
export async function repairPublishedFields(entry: DynamicConfigRegistryEntry): Promise<void> {
  const saved = pickDeclaredFields(
    entry.config,
    await readSavedDynamicConfigFields(entry.config.key),
  )
  const live = entry.config.getFields()
  const stale = Object.entries(saved).filter(([name, value]) => value !== live[name])
  if (stale.length) await publishSavedFields(entry, Object.fromEntries(stale))
}

async function readFields(
  entry: DynamicConfigRegistryEntry,
  names: readonly string[],
): Promise<DynamicConfigFields> {
  const saved = await readSavedDynamicConfigFields(entry.config.key)
  const fields = normalizeFields(entry, pickDeclaredFields(entry.config, saved))
  return Object.fromEntries(names.map(name => [name, fields[name]!]))
}
