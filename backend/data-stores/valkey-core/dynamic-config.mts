import './app-integration.mts'

import type { RegisteredDynamicConfigKey } from '@voucha/config/dynamic-config-registry-order'
// oxlint-disable-next-line no-restricted-imports -- The typed facade must reference the raw class value.
import { DynamicConfig as RawDynamicConfig } from 'valkyries/dynamic-config'
import { createSavedFieldsLoader } from './saved-dynamic-config.mts'

type DynamicConfigOptions = ConstructorParameters<typeof RawDynamicConfig>[0]

/** PostgreSQL holds the saved values. Valkey is a fast copy that refills from them. */
export class DynamicConfig extends RawDynamicConfig {
  constructor(
    options: Omit<DynamicConfigOptions, 'key' | 'loadMissingFields'> & {
      key: RegisteredDynamicConfigKey
    },
  ) {
    super({ ...options, loadMissingFields: createSavedFieldsLoader(options) })
  }
}
