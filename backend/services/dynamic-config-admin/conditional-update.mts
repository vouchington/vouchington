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

export async function applyConditionalUpdate(
  userId: string,
  entry: DynamicConfigRegistryEntry,
  changes: Record<string, unknown>,
  loaded: DynamicConfigFields,
): Promise<boolean> {
  const { config, namespace } = entry
  if (!(config instanceof DynamicConfig)) throw new Error('Expected a Valkey dynamic config')
  const expected: DynamicConfigFields = {}
  for (const field of Object.keys(changes)) {
    if (!Object.hasOwn(loaded, field) || typeof loaded[field] !== config.fieldTypes[field]) {
      throw new DynamicConfigValidationError(`Invalid expected value for ${field}`)
    }
    expected[field] = loaded[field]!
  }
  if (Object.keys(loaded).length !== Object.keys(changes).length) {
    throw new DynamicConfigValidationError('Expected values must match the edited fields')
  }

  const previous = { ...normalizeFields(entry, config.getFields()), ...expected }
  const update = validateDynamicConfigUpdate({ ...entry, validate: undefined }, previous, changes)
  // Guard exactly the other values the cross-field validator read.
  entry.validate?.(
    new Proxy(update.next, {
      get(target, field, receiver): unknown {
        if (typeof field === 'string' && Object.hasOwn(previous, field)) {
          expected[field] = previous[field]!
        }
        return Reflect.get(target, field, receiver)
      },
    }),
  )
  if (namespace === 'copyright' && Object.hasOwn(changes, 'automaticProvisionalWithholding')) {
    const since = deriveAutomaticWithholdingSince(
      previous.automaticProvisionalWithholding,
      update.next.automaticProvisionalWithholding,
      new Date(),
    )
    if (since !== undefined) {
      expected.automaticProvisionalWithholdingSince = previous.automaticProvisionalWithholdingSince!
      update.changes.automaticProvisionalWithholdingSince = since
    }
  }
  // Even an apparent no-op can be stale. Only Valkey can decide.
  const result = await config.setFieldsIfUnchanged(expected, update.changes)
  if (!result.applied) throw new DynamicConfigConflict(result.current)
  if (update.changed) {
    await recordDynamicConfigChange(userId, namespace, expected, { ...expected, ...update.changes })
  }
  return update.changed
}
