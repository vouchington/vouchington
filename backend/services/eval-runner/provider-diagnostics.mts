import { isStructuredDecisionError } from '@vouchington/ai/structured-decisions'

function record(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {}
}

// Anthropic keeps the envelope in APIError.error. OpenAI unwraps its inner error.
// Never fall back to an exception message, headers, or any part of the request.
export function providerDiagnostics(error: unknown, includeMessage: boolean) {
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
