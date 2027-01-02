import OpenAI from 'openai'
import { apiEgressProxyTransport } from '@modules/api-egress-proxy'

let moderationClient: OpenAI | undefined
const MODERATION_ATTEMPT_TIMEOUT_MS = 5_000
const MODERATION_OVERALL_TIMEOUT_MS = 10_000
const MODERATION_MAX_RETRIES = 1

export type OpenAIModerationRequestOptions = { apiSafetyCheck?: true; timeoutMs?: number }

function getModerationClient(): OpenAI {
  if (!moderationClient) {
    const apiKey = process.env.OPENAI_API_KEY?.trim()
    if (!apiKey) throw new Error('OPENAI_API_KEY is not set')
    moderationClient = new OpenAI({
      apiKey,
      fetch: apiEgressProxyTransport.getRoutedFetch('openai_moderation_enabled', 'long-running'),
    })
  }
  return moderationClient
}

/* no-mistakes: integration=openai */
export async function requestOpenAIModeration(
  input: OpenAI.Moderations.ModerationMultiModalInput[],
  model: 'omni-moderation-latest',
  options?: OpenAIModerationRequestOptions,
) {
  const openai = getModerationClient()
  const { apiSafetyCheck, timeoutMs } = options ?? {}
  const timeout = apiSafetyCheck ? MODERATION_ATTEMPT_TIMEOUT_MS : timeoutMs
  return openai.moderations.create(
    { input, model },
    timeout
      ? {
          maxRetries: apiSafetyCheck ? MODERATION_MAX_RETRIES : 0,
          timeout,
          signal: AbortSignal.timeout(apiSafetyCheck ? MODERATION_OVERALL_TIMEOUT_MS : timeout),
        }
      : {},
  )
}
