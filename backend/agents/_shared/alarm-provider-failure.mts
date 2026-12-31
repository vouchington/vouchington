import { recordModelProviderAlarm } from '@modules/on-error'
import type { ModelProviderError } from '@vouchington/ai/providers'
import type { ModelSelection } from '@modules/model-providers/types'

/** Only failures that need an operator, shared by live agents and platform evals. */
export function alarmProviderFailure(
  error: Pick<ModelProviderError, 'code' | 'status'>,
  service: string,
  provider: ModelSelection['provider'],
  record = recordModelProviderAlarm,
): void {
  const { code, status } = error
  if (code === 'client-unavailable' || code === 'credit-balance-too-low') {
    record({ kind: code, service, provider, status })
  } else if (code === 'authentication' || code === 'permission') {
    record({ kind: 'provider-rejected', service, provider, status })
  }
}
