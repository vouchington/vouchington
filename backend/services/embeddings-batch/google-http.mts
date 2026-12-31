import { ModelProviderError } from '@vouchington/ai/providers'
import { apiEgressProxyTransport } from '@modules/api-egress-proxy'
import { accessTokenUntilAborted, VERTEX_API_BASE_URL } from '@modules/vertex'

export class GoogleBatchApiError extends Error {
  readonly status: number
  readonly storage: boolean
  constructor(status: number, storage: boolean) {
    super(`Google batch API request failed (${status})`)
    this.status = status
    this.storage = storage
  }
}

/* no-mistakes: integration=google */
export async function googleRequest(
  url: string,
  init: RequestInit & { duplex?: 'half' } = {},
): Promise<Response> {
  const signal = init.signal ?? AbortSignal.timeout(120_000)
  const token = await accessTokenUntilAborted(signal).catch((err: unknown) => {
    signal.throwIfAborted()
    throw new ModelProviderError('client-unavailable', 'Vertex authentication failed.', {
      retryClass: 'transient',
      cause: err,
    })
  })
  signal.throwIfAborted()
  const headers = new Headers(init.headers)
  headers.set('authorization', `Bearer ${token}`)
  const response = await apiEgressProxyTransport.getRoutedFetch(
    'gemini_embeddings_enabled',
    'long-running',
  )(url, {
    ...init,
    signal,
    headers,
  })
  if (!response.ok) {
    await response.body?.cancel()
    throw new GoogleBatchApiError(response.status, !url.startsWith(`${VERTEX_API_BASE_URL}/`))
  }
  return response
}
