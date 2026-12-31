import { GoogleBatchApiError } from '@services/embeddings-batch/google-http'
import { isStructuredDecisionError } from '@vouchington/ai/structured-decisions'
import onError from '@modules/on-error'
import { isModelProviderError } from '@vouchington/ai/providers'
import { alarmProviderFailure } from '@agents/_shared/alarm-provider-failure'
import { EvalProviderFailure } from '@modules/on-error/console-format'
import type { EvalJob } from '@services/evals/job-store'
import type { ModelSelection } from '@modules/model-providers/types'

export function errorStatus(error: unknown) {
  return error instanceof Error && 'status' in error && typeof error.status === 'number'
    ? error.status
    : undefined
}

// Decisions can carry a typed credential cause. Vertex job creation wraps failures
// after the upload so the runner can reconcile an uncertain submission.
function unwrapProviderError(error: unknown, stage: string) {
  if (isModelProviderError(error)) return error
  if (
    (isStructuredDecisionError(error) || (stage === 'submit' && error instanceof Error)) &&
    isModelProviderError(error.cause)
  )
    return error.cause
  return error
}

function operatorFailure(error: unknown) {
  if (isModelProviderError(error)) return error
  if (!isStructuredDecisionError(error) && !(error instanceof GoogleBatchApiError)) return undefined
  const { status } = error
  if (status === 401) return { code: 'authentication', status } as const
  if (status === 403) return { code: 'permission', status } as const
  return undefined
}

export function reportFailure(
  job: { id: string; progress: Pick<EvalJob['progress'], 'arms' | 'armIndex' | 'keyId'> },
  stage: string,
  error: unknown,
  selection?: ModelSelection,
) {
  const arm = selection ?? job.progress.arms[job.progress.armIndex]!
  const status = errorStatus(error)
  const code =
    isModelProviderError(error) || isStructuredDecisionError(error)
      ? error.code
      : error instanceof TypeError
        ? 'type_error'
        : error instanceof Error && error.name === 'TimeoutError'
          ? 'timeout'
          : 'unknown'
  const detail = { stage, status, code, jobId: job.id, provider: arm.provider, model: arm.model }
  const personal = job.progress.keyId !== null || stage === 'personal'
  const providerError = unwrapProviderError(error, stage)
  if (!personal && arm.provider !== 'typesafe') {
    const alarm = operatorFailure(providerError)
    if (alarm) alarmProviderFailure(alarm, stage === 'judge' ? 'eval-judge' : 'eval', arm.provider)
  }
  if (stage !== 'personal' || ![401, 403, 429].includes(status ?? 0)) {
    const diagnostics = providerDiagnostics(
      providerError,
      !personal && [400, 401, 403, 404].includes(status ?? 0),
    )
    onError(new EvalProviderFailure(detail, diagnostics))
  }
  return detail
}

function record(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {}
}

// Anthropic keeps the envelope in APIError.error. OpenAI unwraps its inner error.
// Never fall back to an exception message, headers, or any part of the request.
function providerDiagnostics(error: unknown, includeMessage: boolean) {
  const sdk = record(error instanceof Error && error.cause ? error.cause : error)
  const body = sdk.error instanceof Error ? {} : record(sdk.error)
  const parsed = body.error instanceof Error ? {} : 'error' in body ? record(body.error) : body
  const detail = isStructuredDecisionError(error) ? error.detail : undefined
  const message = parsed.message ?? detail?.providerMessage
  return {
    providerErrorType: parsed.type ?? parsed.status ?? detail?.errorType,
    providerRequestId: body.request_id ?? sdk.requestID ?? sdk.request_id,
    providerMessage: includeMessage && typeof message === 'string' ? message : undefined,
  }
}

export function isAdmissionFailure(
  err: unknown,
): err is Error & { expose: unknown; status: number } {
  return (
    err instanceof Error &&
    'expose' in err &&
    'status' in err &&
    typeof err.status === 'number' &&
    err.status >= 400 &&
    err.status < 500
  )
}
