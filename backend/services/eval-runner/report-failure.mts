import { providerDiagnostics } from './provider-diagnostics.mts'
import { isStructuredDecisionError } from '@vouchington/ai/structured-decisions'
import onError from '@modules/on-error'
import { isModelProviderError } from '@vouchington/ai/providers'
import { alarmProviderFailure, errorStatus } from '@agents/_shared/alarm-provider-failure'
import { EvalProviderFailure } from '@modules/on-error/console-format'
import type { EvalJob } from '@services/evals/job-store'
import type { ModelSelection } from '@modules/model-providers/types'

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

// The worker's failed listener logs rethrown errors. Only emit the provider alarm here.
export function alarmReceiptFailure(
  job: Pick<EvalJob, 'progress'>,
  selection: ModelSelection,
  error: unknown,
): never {
  if (job.progress.keyId === null) alarmProviderFailure(error, 'eval', selection.provider)
  throw error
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
    alarmProviderFailure(providerError, stage === 'judge' ? 'eval-judge' : 'eval', arm.provider)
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
