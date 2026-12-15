import { getExternalFetch } from '@modules/utils/http'
import { apiEgressProxyTransport } from '@modules/api-egress-proxy'
import { getOpenAIClient } from '@modules/openai-utils/client'
import { getAnthropicClient } from './anthropic-client.mts'
import type { ModelSelection } from './types.mts'

// Read model metadata once. Discard provider errors, which may quote a credential.
/* no-mistakes: integration=openai */
/* no-mistakes: integration=anthropic */
/* no-mistakes: integration=google */
export async function validatePersonalCredential(
  { provider, model }: ModelSelection | { provider: 'openrouter'; model?: never },
  key: string,
) {
  const signal = AbortSignal.timeout(10000)
  try {
    if (provider === 'openrouter') {
      const response = await getExternalFetch()('https://openrouter.ai/api/v1/key', {
        headers: { authorization: `Bearer ${key}` },
        signal,
        redirect: 'error',
      })
      await response.body?.cancel()
      return response.ok || rejected(response.status)
    }
    if (provider === 'anthropic') {
      await getAnthropicClient(key).models.retrieve(model, {}, { signal, maxRetries: 0 })
      return true
    }
    if (provider === 'openai') {
      await getOpenAIClient(key).models.retrieve(model, { signal, maxRetries: 0 })
      return true
    }
    const response = await apiEgressProxyTransport.getRoutedFetch(
      'gemini_embeddings_enabled',
      'long-running',
    )(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}`, {
      redirect: 'error',
      headers: { 'x-goog-api-key': key },
      signal,
    })
    await response.body?.cancel()
    if (response.ok) return true
    return rejected(response.status)
  } catch (err) {
    return rejected(err instanceof Error && 'status' in err ? err.status : undefined)
  }
}

function rejected(status: unknown) {
  if (status === 400 || status === 401 || status === 403) return false
  throw new Error('Provider validation unavailable')
}
