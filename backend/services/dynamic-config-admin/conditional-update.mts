import { dynamicConfigPrimaryValkeyClient } from '@data-stores/valkey/clients'
import { DynamicConfig } from '@data-stores/valkey/dynamic-config'
import { deriveAutomaticWithholdingSince } from '@services/copyright-notices/config'
import { recordDynamicConfigChange } from '@services/dynamic-config-audit'
import {
  normalizeFields,
  type DynamicConfigFields,
  type DynamicConfigRegistryEntry,
} from '@vouchington/dynamic-config'
import { DynamicConfigValidationError, validateDynamicConfigUpdate } from 'valkyries/dynamic-config'

export class DynamicConfigConflict extends Error {
  readonly current: DynamicConfigFields
  constructor(current: DynamicConfigFields) {
    super('Dynamic config changed during editing')
    this.current = current
  }
}

export class DynamicConfigHistoryFailure extends Error {
  constructor(cause: unknown) {
    super('Setting saved without a history entry', { cause })
  }
}

export async function applyConditionalUpdate(
  userId: string,
  entry: DynamicConfigRegistryEntry,
  changes: Record<string, unknown>,
  loaded: DynamicConfigFields,
): Promise<boolean> {
  const { config, namespace } = entry
  if (!(config instanceof DynamicConfig)) throw new Error('Expected a Valkey dynamic config')
  for (const field of Object.keys(changes)) {
    if (!Object.hasOwn(loaded, field) || typeof loaded[field] !== config.fieldTypes[field]) {
      throw new DynamicConfigValidationError(`Invalid expected value for ${field}`)
    }
  }
  if (Object.keys(loaded).length !== Object.keys(changes).length) {
    throw new DynamicConfigValidationError('Expected values must match the edited fields')
  }

  const previous = { ...normalizeFields(entry, config.getFields()), ...loaded }
  const compared = new Set(Object.keys(changes))
  const update = await validateEdit(entry, config, previous, compared, changes)
  if (namespace === 'copyright' && Object.hasOwn(changes, 'automaticProvisionalWithholding')) {
    const since = deriveAutomaticWithholdingSince(
      previous.automaticProvisionalWithholding,
      update.next.automaticProvisionalWithholding,
      new Date(),
    )
    if (since !== undefined) {
      compared.add('automaticProvisionalWithholdingSince')
      update.changes.automaticProvisionalWithholdingSince = since
    }
  }
  // Even an apparent no-op can be stale. Only Valkey can decide.
  const expected = Object.fromEntries(Array.from(compared, field => [field, previous[field]!]))
  const result = await config.setFieldsIfUnchanged(expected, update.changes)
  if (!result.applied) throw new DynamicConfigConflict(result.current)
  if (update.changed) {
    try {
      await recordDynamicConfigChange(userId, namespace, expected, {
        ...expected,
        ...update.changes,
      })
    } catch (err) {
      throw new DynamicConfigHistoryFailure(err)
    }
  }
  return update.changed
}

async function validateEdit(
  entry: DynamicConfigRegistryEntry,
  config: InstanceType<typeof DynamicConfig>,
  previous: DynamicConfigFields,
  compared: Set<string>,
  changes: Record<string, unknown>,
) {
  try {
    const update = validateDynamicConfigUpdate({ ...entry, validate: undefined }, previous, changes)
    // Guard exactly the other values the cross-field validator read.
    entry.validate?.(
      new Proxy(update.next, {
        get(target, field, receiver): unknown {
          if (typeof field === 'string' && Object.hasOwn(previous, field)) {
            compared.add(field)
          }
          return Reflect.get(target, field, receiver)
        },
      }),
    )
    return update
  } catch (err) {
    if (!(err instanceof DynamicConfigValidationError) || !compared.size) throw err
    // The validator ran against cached dependencies. Compare one primary snapshot
    // without publishing or writing even a no-op to discover a stale edit.
    const names = [...compared]
    const values = await dynamicConfigPrimaryValkeyClient.hmget(config.key, names)
    const current: DynamicConfigFields = {}
    for (const [index, name] of names.entries()) {
      const raw = values[index]
      current[name] =
        raw === null
          ? config.defaultFields[name]!
          : config.parseField(config.fieldTypes[name]!, raw!.toString())
    }
    if (names.some(name => previous[name] !== current[name]))
      throw new DynamicConfigConflict(current)
    throw err
  }
}
