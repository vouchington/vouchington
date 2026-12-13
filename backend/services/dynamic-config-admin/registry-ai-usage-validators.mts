import {
  describeInvalidModelSelection,
  DIRECT_SERVICE_SLUGS,
  PROMPT_SERVICE_SLUGS,
  resolvePromptOverride,
  modelFieldName,
  providerFieldName,
} from '@modules/model-providers/routing'
import { DynamicConfigValidationError } from 'valkyries/dynamic-config'
import type { DynamicConfigFields } from '@vouchington/dynamic-config'

/**
 * Rejects a save that would leave a service on an unknown provider, a model from the other
 * provider, or an unpriced model (whose usage would record as unpriced and trip the spend cap).
 */
export function validateModelRoutingConfig(next: DynamicConfigFields): void {
  for (const slug of DIRECT_SERVICE_SLUGS) {
    const problem = describeInvalidModelSelection(
      next[providerFieldName(slug)],
      next[modelFieldName(slug)],
    )
    if (problem) throw new DynamicConfigValidationError(`${slug}: ${problem}`)
  }
  for (const slug of PROMPT_SERVICE_SLUGS) {
    try {
      resolvePromptOverride(slug, next)
    } catch (err) {
      if (!(err instanceof RangeError)) throw err
      throw new DynamicConfigValidationError(`${slug}: ${err.message}`)
    }
  }
}
