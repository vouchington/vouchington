import { setTimeout as delay } from 'node:timers/promises'
import { write, type QueryExecutor } from '@data-stores/psql'
import onError from '@modules/on-error'
import sql from 'sql-template-strings'
import type { DynamicConfigField, DynamicConfigFieldType } from 'valkyries'

const VALKEY_KEY_PREFIX = 'dynamic-config:'
const RETRY_DELAY_MS = 1000
const MAX_RETRY_DELAY_MS = 30_000

type ConfigSchema = { key: string; fieldTypes: Record<string, DynamicConfigFieldType> }
type SavedRow = { configuration_key: string; fields: Record<string, unknown> }

/** The key of a config's row in `dynamic_configuration_values`: its Valkey key without the prefix. */
export function savedDynamicConfigKey(valkeyKey: string): string {
  return valkeyKey.startsWith(VALKEY_KEY_PREFIX)
    ? valkeyKey.slice(VALKEY_KEY_PREFIX.length)
    : valkeyKey
}

/**
 * Every value an administrator saved for this config, read from the primary. Inside a transaction,
 * pass its query, so that this read does not wait for a second connection.
 */
export async function readSavedDynamicConfigFields(
  valkeyKey: string,
  query: QueryExecutor = write,
): Promise<Record<string, unknown>> {
  const { rows } = await query<Pick<SavedRow, 'fields'>>(sql`/* readSavedDynamicConfigFields */
    SELECT fields FROM dynamic_configuration_values
    WHERE configuration_key = ${savedDynamicConfigKey(valkeyKey)}`)
  return rows[0]?.fields ?? {}
}

/** Drops values of fields that the code no longer declares, or now declares with another type. */
export function pickDeclaredFields(
  { fieldTypes }: Pick<ConfigSchema, 'fieldTypes'>,
  saved: Record<string, unknown>,
): Record<string, DynamicConfigField> {
  return Object.fromEntries(
    Object.entries(saved).filter(
      (entry): entry is [string, DynamicConfigField] =>
        Object.hasOwn(fieldTypes, entry[0]) && typeof entry[1] === fieldTypes[entry[0]],
    ),
  )
}

let pendingRead: Promise<Map<string, SavedRow['fields']>> | undefined

/**
 * Supplies saved values for the fields that Valkey lost. A process starts all of its configs at
 * once, so configs that miss together share one read of this small table. A config never starts
 * again after its first load fails, so the read repeats until PostgreSQL answers.
 */
export function createSavedFieldsLoader(schema: ConfigSchema, query: QueryExecutor = write) {
  return async (): Promise<Record<string, DynamicConfigField>> => {
    pendingRead ??= readAllSavedFields(query, RETRY_DELAY_MS).finally(() => {
      pendingRead = undefined
    })
    const saved = await pendingRead
    return pickDeclaredFields(schema, saved.get(schema.key) ?? {})
  }
}

async function readAllSavedFields(
  query: QueryExecutor,
  retryDelayMs: number,
): Promise<Map<string, SavedRow['fields']>> {
  try {
    const { rows } = await query<SavedRow>(sql`/* readAllSavedDynamicConfigFields */
      SELECT configuration_key, fields FROM dynamic_configuration_values`)
    return new Map(rows.map(row => [row.configuration_key, row.fields]))
  } catch (err) {
    onError(err instanceof Error ? err : new Error(String(err), { cause: err }))
  }
  // Without `ref`, a process that has nothing else to do can still exit.
  await delay(retryDelayMs, undefined, { ref: false })
  return readAllSavedFields(query, Math.min(retryDelayMs * 2, MAX_RETRY_DELAY_MS))
}
