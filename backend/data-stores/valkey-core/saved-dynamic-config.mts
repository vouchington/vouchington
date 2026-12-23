import { write } from '@data-stores/psql'
import sql from 'sql-template-strings'
import type { DynamicConfigField, DynamicConfigFieldType } from 'valkyries'

const VALKEY_KEY_PREFIX = 'dynamic-config:'

type ConfigSchema = { key: string; fieldTypes: Record<string, DynamicConfigFieldType> }
type SavedRow = { configuration_key: string; fields: Record<string, unknown> }

/** The key of a config's row in `dynamic_configuration_values`: its Valkey key without the prefix. */
export function savedDynamicConfigKey(valkeyKey: string): string {
  return valkeyKey.startsWith(VALKEY_KEY_PREFIX)
    ? valkeyKey.slice(VALKEY_KEY_PREFIX.length)
    : valkeyKey
}

/** Every value an administrator saved for this config, read from the primary. */
export async function readSavedDynamicConfigFields(
  valkeyKey: string,
): Promise<Record<string, unknown>> {
  const { rows } = await write<Pick<SavedRow, 'fields'>>(sql`/* readSavedDynamicConfigFields */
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
 * once, so configs that miss together share one read of this small table.
 */
export function createSavedFieldsLoader(schema: ConfigSchema) {
  return async (): Promise<Record<string, DynamicConfigField>> => {
    pendingRead ??= readAllSavedFields().finally(() => {
      pendingRead = undefined
    })
    const saved = await pendingRead
    return pickDeclaredFields(schema, saved.get(schema.key) ?? {})
  }
}

async function readAllSavedFields(): Promise<Map<string, SavedRow['fields']>> {
  const { rows } = await write<SavedRow>(sql`/* readAllSavedDynamicConfigFields */
    SELECT configuration_key, fields FROM dynamic_configuration_values`)
  return new Map(rows.map(row => [row.configuration_key, row.fields]))
}
