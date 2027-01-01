import { recordModelProviderAlarm } from '@modules/on-error'
import { classifyAnthropicError, isModelProviderError } from '@vouchington/ai/providers'
import type { ModelSelection } from '@modules/model-providers/types'
import { isMissingOpenAICredential } from '@modules/openai-utils/missing-client-credential'

export function errorStatus(error: unknown) {
  return error instanceof Error && 'status' in error && typeof error.status === 'number'
    ? error.status
    : undefined
}

// Call at provider boundaries only. Local HTTP assertions carry expose, even for a 403.
function alarmKind(error: unknown, status: number | undefined) {
  if (!(error instanceof Error) || 'expose' in error) return
  if (status === 401 || status === 403) return 'provider-rejected'
  if (isMissingOpenAICredential(error)) return 'client-unavailable'
  const classified = classifyAnthropicError(error)
  if (!isModelProviderError(classified)) return
  const { code } = classified
  if (code === 'client-unavailable' || code === 'credit-balance-too-low') return code
  if (code === 'authentication' || code === 'permission') return 'provider-rejected'
  return undefined
}

// Token acquisition can recover on retry. Raising an alarm never changes retry policy.
export function alarmProviderFailure(
  error: unknown,
  service: string,
  provider: ModelSelection['provider'],
  record = recordModelProviderAlarm,
) {
  const status = errorStatus(error)
  const kind = alarmKind(error, status)
  if (kind) record({ kind, service, provider, status })
}
