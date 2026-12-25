import { apiEgressProxyTransport } from '@modules/api-egress-proxy'
import { isPricedModel } from './pricing.mts'
import { VertexAuthenticationError, vertexRequest } from '@modules/vertex'
import {
  isAmbiguousBilledHttpStatus,
  ModelProviderError,
  parseRetryAfter,
} from '@vouchington/ai/providers'

/**
 * The function `@vouchington/ai/providers` calls to send a `generateContent` body. Its `maxRetries`
 * option is not read: every request here makes a single attempt.
 */
export type GeminiClient = (
  model: string,
  body: unknown,
  options?: { signal?: AbortSignal },
) => Promise<unknown>

export const vertexGeminiClient: GeminiClient = async (model, body, options) => {
  if (!isPricedModel('gemini', model))
    throw new ModelProviderError('unsupported-parameter', 'Model unavailable on Vertex US.', {
      retryClass: 'permanent',
    })
  return generateContent(model, body, options?.signal, null)
}

/** The key lives only in this caller's closure. Never fall back to the platform account. */
export function createGeminiApiClient(apiKey: string): GeminiClient {
  if (typeof apiKey !== 'string' || !/^[\x21-\x7e]+$/u.test(apiKey))
    throw new ModelProviderError('client-unavailable', 'Invalid Gemini API key.', {
      retryClass: 'permanent',
    })
  return (model, body, options) => generateContent(model, body, options?.signal, apiKey)
}

/** Fail closed after one attempt. A network failure after dispatch can still be billed. */
/* no-mistakes: integration=google */
async function generateContent(
  model: string,
  body: unknown,
  callerSignal: AbortSignal | undefined,
  apiKey: string | null,
): Promise<unknown> {
  const timeout = AbortSignal.timeout(120_000)
  const signal = callerSignal ? AbortSignal.any([callerSignal, timeout]) : timeout
  signal.throwIfAborted()
  try {
    const response =
      apiKey === null
        ? await vertexRequest(model, 'generateContent', body, signal)
        : await apiEgressProxyTransport.getRoutedFetch('gemini_embeddings_enabled', 'long-running')(
            `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
            {
              method: 'POST',
              redirect: 'error',
              headers: { 'x-goog-api-key': apiKey, 'content-type': 'application/json' },
              body: JSON.stringify(body),
              signal,
            },
          )
    if (!response.ok) {
      await response.body?.cancel()
      throw responseError(response)
    }
    return await response.json()
  } catch (err) {
    if (err instanceof ModelProviderError) throw err
    if (err instanceof VertexAuthenticationError)
      throw new ModelProviderError('client-unavailable', 'Vertex authentication failed.', {
        retryClass: 'transient',
        cause: err,
      })
    if (err instanceof SyntaxError)
      throw new ModelProviderError('invalid-response', 'Gemini returned invalid JSON.', {
        retryClass: 'permanent',
        ambiguousBilled: true,
        cause: err,
      })
    throw new ModelProviderError('connection', 'Gemini request failed.', {
      retryClass: 'permanent',
      ambiguousBilled: true,
      cause: err,
    })
  }
}

function responseError({ status, headers }: Response): ModelProviderError {
  const ambiguousBilled = isAmbiguousBilledHttpStatus(status)
  const retryAfterMs = parseRetryAfter(headers.get('retry-after'))
  return new ModelProviderError(errorCode(status), `Gemini returned HTTP ${status}.`, {
    status,
    // Defer explicit rate limits. A server failure may already have billed the request.
    retryClass: status === 429 ? 'transient' : 'permanent',
    ambiguousBilled,
    ...(ambiguousBilled && retryAfterMs !== null ? { retryAfterMs } : {}),
  })
}

function errorCode(status: number) {
  if (status === 429) return 'rate-limited'
  if (status >= 500) return 'server-error'
  if (status === 401) return 'authentication'
  if (status === 403) return 'permission'
  return 'invalid-request'
}
