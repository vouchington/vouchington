import {
  pickDeclaredFields,
  readSavedDynamicConfigFields,
  savedDynamicConfigKey,
} from '@data-stores/valkey-core/saved-dynamic-config'
import { deriveAutomaticWithholdingSince } from '@services/copyright-notices/config'
import { saveDynamicConfigChange } from '@services/dynamic-config-audit'
import {
  normalizeFields,
  type DynamicConfigFields,
  type DynamicConfigRegistryEntry,
} from '@vouchington/dynamic-config'
import { DynamicConfigValidationError, validateDynamicConfigUpdate } from 'valkyries/dynamic-config'
import { DynamicConfigNotApplied, pickSavedFields, publishSavedFields } from './publish.mts'

const MAX_SAVE_ATTEMPTS = 3

export class DynamicConfigConflict extends Error {
  readonly current: DynamicConfigFields
  constructor(current: DynamicConfigFields) {
    super('Dynamic config changed during editing')
    this.current = current
  }
}

type UpdateOptions = {
  /** Values the editor saw. The change is refused when a saved value differs. */
  expected?: DynamicConfigFields | undefined
  /** Extra facts for the history entry only. */
  historyFields?: Record<string, unknown> | undefined
}

/** Saves changes to PostgreSQL, then copies them to Valkey. Returns whether a value changed. */
export async function applyDynamicConfigUpdate(
  userId: string,
  entry: DynamicConfigRegistryEntry,
  changes: Record<string, unknown>,
  options: UpdateOptions,
): Promise<boolean> {
  if (options.expected) assertExpectedMatchesChanges(entry, changes, options.expected)
  const update = await saveChanges(userId, entry, changes, options, MAX_SAVE_ATTEMPTS)
  try {
    // An unchanged saved value is copied too, in case an earlier save did not reach Valkey.
    const names = new Set([...Object.keys(changes), ...Object.keys(update.changes)])
    if (entry.namespace === 'copyright' && names.has('automaticProvisionalWithholding')) {
      names.add('automaticProvisionalWithholdingSince')
    }
    await publishSavedFields(entry, pickSavedFields(entry, update.saved, names))
  } catch (err) {
    throw new DynamicConfigNotApplied(err)
  }
  return update.changed
}

async function saveChanges(
  userId: string,
  entry: DynamicConfigRegistryEntry,
  changes: Record<string, unknown>,
  options: UpdateOptions,
  attemptsLeft: number,
): Promise<ReturnType<typeof prepareUpdate> & { saved: Record<string, unknown> }> {
  const { expected, historyFields } = options
  const savedBefore = await readSavedDynamicConfigFields(entry.config.key)
  const previous = normalizeFields(entry, pickDeclaredFields(entry.config, savedBefore))
  const stale = expected && Object.keys(expected).some(name => expected[name] !== previous[name])
  if (stale || attemptsLeft === 0) {
    throw new DynamicConfigConflict(getComparedFields(entry, previous, changes))
  }
  const update = prepareUpdate(entry, previous, changes)
  if (!update.changed) return { ...update, saved: savedBefore }
  const savedAfter = { ...savedBefore, ...update.changes }
  const stored = await saveDynamicConfigChange({
    userId,
    namespace: entry.namespace,
    key: savedDynamicConfigKey(entry.config.key),
    saved: { before: savedBefore, after: savedAfter },
    history: { before: previous, after: { ...update.next, ...historyFields } },
  })
  // Another save came first, perhaps to a different field. Check this one against its result.
  return stored
    ? { ...update, saved: savedAfter }
    : saveChanges(userId, entry, changes, options, attemptsLeft - 1)
}

function assertExpectedMatchesChanges(
  { config }: DynamicConfigRegistryEntry,
  changes: Record<string, unknown>,
  expected: DynamicConfigFields,
): void {
  for (const field of Object.keys(changes)) {
    if (!Object.hasOwn(expected, field) || typeof expected[field] !== config.fieldTypes[field]) {
      throw new DynamicConfigValidationError(`Invalid expected value for ${field}`)
    }
  }
  if (Object.keys(expected).length !== Object.keys(changes).length) {
    throw new DynamicConfigValidationError('Expected values must match the edited fields')
  }
}

function prepareUpdate(
  entry: DynamicConfigRegistryEntry,
  previous: DynamicConfigFields,
  changes: Record<string, unknown>,
) {
  const update = validateDynamicConfigUpdate(entry, previous, changes)
  if (entry.namespace !== 'copyright') return update
  const since = deriveAutomaticWithholdingSince(
    previous.automaticProvisionalWithholding,
    update.next.automaticProvisionalWithholding,
    new Date(),
  )
  if (since === undefined) return update
  const switched = { automaticProvisionalWithholdingSince: since }
  return {
    ...update,
    changes: { ...update.changes, ...switched },
    next: { ...update.next, ...switched },
  }
}

/** The edited fields, plus the related ones that validation reads, so an editor sees both. */
function getComparedFields(
  entry: DynamicConfigRegistryEntry,
  saved: DynamicConfigFields,
  changes: Record<string, unknown>,
): DynamicConfigFields {
  const compared = new Set(Object.keys(changes))
  try {
    const { next } = validateDynamicConfigUpdate({ ...entry, validate: undefined }, saved, changes)
    entry.validate?.(
      new Proxy(next, {
        get(target, field, receiver): unknown {
          if (typeof field === 'string' && Object.hasOwn(saved, field)) compared.add(field)
          return Reflect.get(target, field, receiver)
        },
      }),
    )
  } catch (err) {
    // The edit is refused as stale either way. Only the fields that validation read matter here.
    if (!(err instanceof DynamicConfigValidationError)) throw err
  }
  return Object.fromEntries([...compared].map(name => [name, saved[name]!]))
}
