import { randomUUID } from 'node:crypto'
import '@data-stores/valkey/dynamic-config'
import { closeDynamicConfigValkeySubscriptionClient } from 'valkyries'
// oxlint-disable-next-line no-restricted-imports -- Isolated test keys intentionally bypass the production registry union.
import { DynamicConfig as RawDynamicConfig, dynamicConfigs } from 'valkyries/dynamic-config'
import { holdDynamicConfigFieldsAcrossRefresh } from './dynamic-config-overlay.mts'
import { operationalTestOverrides } from './dynamic-config-operational-baseline.mts'

const TEST_DYNAMIC_CONFIG_PREFIX = 'dynamic-config:test-'
const TEST_DYNAMIC_CONFIG_KEY_PREFIX = 'test-'
const TEST_RATE_LIMIT_THRESHOLD = 99_999
const CONTRIBUTION_LIMIT_KEY = 'dynamic-config:contribution-rate-limits'

type DynamicConfigField = Parameters<RawDynamicConfig['setFields']>[0][string]

type DynamicConfigSchema = Pick<RawDynamicConfig, 'key' | 'fieldTypes' | 'defaultFields'>

export type TestDynamicConfig = DynamicConfigSchema & Pick<RawDynamicConfig, 'fields'>

type PersistableTestDynamicConfig = DynamicConfigSchema & Pick<RawDynamicConfig, 'setFields'>

export function createDynamicConfigTestKey(prefix = 'config'): string {
  const workerId = process.env.VITEST_WORKER_ID ?? 'worker'

  return `${TEST_DYNAMIC_CONFIG_KEY_PREFIX}${workerId}-${prefix}-${randomUUID()}`
}

export function createDynamicConfigForTest(
  options: ConstructorParameters<typeof RawDynamicConfig>[0],
): RawDynamicConfig {
  return new RawDynamicConfig(options)
}

export function createDynamicConfigTestBaseline(
  config: DynamicConfigSchema,
): Record<string, DynamicConfigField> {
  const baseline = { ...config.defaultFields }

  if (config.key === 'dynamic-config:route-rate-limit-config') {
    return {
      ...baseline,
      enabled: false,
      anon_read: TEST_RATE_LIMIT_THRESHOLD,
      anon_write: TEST_RATE_LIMIT_THRESHOLD,
      anon_sensitive: TEST_RATE_LIMIT_THRESHOLD,
      anon_beacon: TEST_RATE_LIMIT_THRESHOLD,
      anon_oauth_callback: TEST_RATE_LIMIT_THRESHOLD,
    }
  }

  if (config.key === 'dynamic-config:rate-limit-thresholds') {
    for (const name of Object.keys(config.fieldTypes)) {
      if (/_tier[0-5]$/.test(name)) baseline[name] = TEST_RATE_LIMIT_THRESHOLD
    }
    return baseline
  }

  if (config.key === CONTRIBUTION_LIMIT_KEY) {
    for (const name of Object.keys(config.fieldTypes)) {
      if (name.endsWith('_limit')) baseline[name] = TEST_RATE_LIMIT_THRESHOLD
    }
    return baseline
  }

  return { ...baseline, ...operationalTestOverrides(config.key) }
}

export async function persistDynamicConfigTestBaseline(
  config: PersistableTestDynamicConfig,
): Promise<void> {
  // Workers install relaxed contribution limits locally. Playwright shares this Valkey.
  if (config.key === CONTRIBUTION_LIMIT_KEY) return
  await config.setFields(createDynamicConfigTestBaseline(config))
}

export function resetDynamicConfigToTestBaseline(config: TestDynamicConfig): void {
  const baseline = createDynamicConfigTestBaseline(config)
  config.fields.clear()
  for (const [name, value] of Object.entries(baseline)) config.fields.set(name, value)
}

export function overrideDynamicConfigFieldsForTest(
  config: TestDynamicConfig,
  overrides: Record<string, DynamicConfigField>,
): () => void {
  const validatedOverrides = validateOverrides(config, overrides)
  const snapshot = validatedOverrides.map(([name]) => ({
    name,
    hadValue: config.fields.has(name),
    value: config.fields.get(name),
  }))
  let restored = false

  pinDynamicConfigFields(config, overrides)
  const release = holdDynamicConfigFieldsAcrossRefresh(config, Object.keys(overrides))

  return function restoreDynamicConfigFields(): void {
    if (restored) return
    restored = true
    release()
    for (const { name, hadValue, value } of snapshot) {
      if (hadValue && value !== undefined) config.fields.set(name, value)
      else config.fields.delete(name)
    }
  }
}

export function pinDynamicConfigFields(
  config: TestDynamicConfig,
  overrides: Record<string, DynamicConfigField>,
): void {
  for (const [name, value] of validateOverrides(config, overrides)) config.fields.set(name, value)
}

export function snapshotDynamicConfigFieldsForTest(
  configs: readonly TestDynamicConfig[],
): () => void {
  const snapshots = configs.map(config => ({ config, fields: new Map(config.fields) }))
  let restored = false

  return function restoreDynamicConfigSnapshots(): void {
    if (restored) return
    restored = true
    for (const { config, fields } of snapshots.toReversed()) {
      config.fields.clear()
      for (const [name, value] of fields) config.fields.set(name, value)
    }
  }
}

export function deleteDynamicConfigFieldsForTest(
  config: TestDynamicConfig,
  names: readonly string[],
): () => void {
  for (const name of names) {
    if (!config.fieldTypes[name]) throw new Error(`Unknown DynamicConfig test field: ${name}`)
  }
  const restore = snapshotDynamicConfigFieldsForTest([config])
  for (const name of names) config.fields.delete(name)
  return restore
}

export function overrideUncheckedDynamicConfigFieldsForTest(
  config: TestDynamicConfig,
  overrides: Record<string, unknown>,
): () => void {
  for (const name of Object.keys(overrides)) {
    if (!config.fieldTypes[name]) throw new Error(`Unknown DynamicConfig test field: ${name}`)
  }
  const restore = snapshotDynamicConfigFieldsForTest([config])
  for (const [name, value] of Object.entries(overrides)) {
    config.fields.set(name, value as DynamicConfigField)
  }
  return restore
}

export async function closeTestDynamicConfigs(): Promise<void> {
  const testConfigs = [...dynamicConfigs].filter(config =>
    config.key.startsWith(TEST_DYNAMIC_CONFIG_PREFIX),
  )
  await Promise.all(testConfigs.map(config => config.close()))
}

export async function closeTestDynamicConfigContext(): Promise<void> {
  await closeTestDynamicConfigs()
  await closeDynamicConfigValkeySubscriptionClient()
}

// The subscription client belongs to the whole process and closes at shutdown. Closing it here would
// stop updates for every other config, and each closed client keeps its socket for up to 3 seconds.
export async function closeScopedDynamicConfigContext(
  configs: Array<{ close(): Promise<void> }>,
): Promise<void> {
  await Promise.all(configs.map(config => config.close()))
}

function validateOverrides(
  config: TestDynamicConfig,
  overrides: Record<string, DynamicConfigField>,
): Array<[string, DynamicConfigField]> {
  const validated: Array<[string, DynamicConfigField]> = []

  for (const [name, value] of Object.entries(overrides)) {
    const expectedType = config.fieldTypes[name]
    if (!expectedType) throw new Error(`Unknown DynamicConfig test field: ${name}`)
    if (typeof value !== expectedType) {
      throw new TypeError(
        `DynamicConfig test field ${name} must be ${expectedType}, received ${typeof value}`,
      )
    }
    if (expectedType === 'number' && !Number.isFinite(value)) {
      throw new TypeError(`DynamicConfig test field ${name} must be a finite number`)
    }
    validated.push([name, value])
  }
  return validated
}
