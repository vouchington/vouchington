import Anthropic from '@anthropic-ai/sdk'
import { getLongRunningExternalFetch } from '@modules/utils'
import { ModelProviderError } from '@vouchington/ai/providers'

type Credentials = { apiKey: string; authToken: null } | { apiKey: null; authToken: string }

/**
 * `ANTHROPIC_API_KEY` (ECS, local) wins; `ANTHROPIC_AUTH_TOKEN` (the CI federation token) is used
 * only when the key is unset. Neither set is a recorded failure, never a crash: boot does not
 * require the key, and a run that needs it ends through the caller's client-unavailable path.
 */
function resolveAnthropicCredentials(): Credentials {
  const apiKey = process.env.ANTHROPIC_API_KEY?.trim()
  if (apiKey) return { apiKey, authToken: null }
  const authToken = process.env.ANTHROPIC_AUTH_TOKEN?.trim()
  if (authToken) return { apiKey: null, authToken }
  throw new ModelProviderError(
    'client-unavailable',
    'Neither ANTHROPIC_API_KEY nor ANTHROPIC_AUTH_TOKEN is set.',
    { retryClass: 'permanent' },
  )
}

let cached: { credential: string; client: Anthropic } | undefined

/**
 * The shared client. A request without its own `maxRetries` makes one attempt; a request that
 * carries a budget (forwarded by the package) overrides this per call. It uses the same long-running fetch as
 * the OpenAI client; Node's default happy-eyeballs stays on because the API tasks reach
 * `api.anthropic.com` over IPv6 only.
 */
export function getAnthropicClient(apiKey?: string): Anthropic {
  if (apiKey !== undefined) {
    if (!apiKey.trim())
      throw new ModelProviderError('client-unavailable', 'Missing Anthropic key', {
        retryClass: 'permanent',
      })
    return new Anthropic({
      apiKey,
      authToken: null,
      maxRetries: 0,
      logLevel: 'off',
      fetch: getLongRunningExternalFetch(),
    })
  }
  const credentials = resolveAnthropicCredentials()
  const credential = credentials.apiKey ?? credentials.authToken
  if (cached?.credential === credential) return cached.client
  const client = new Anthropic({
    ...credentials,
    maxRetries: 0,
    fetch: getLongRunningExternalFetch(),
  })
  cached = { credential, client }
  return client
}
