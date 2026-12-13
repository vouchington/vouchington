import OpenAI from 'openai'
import { getLongRunningExternalFetch } from '@modules/utils'
import { getReceiverBoundProperty } from '@modules/utils/receiver-bound-property'
import { MissingModelClientCredentialError } from './missing-client-credential.mts'

export { toStreamingFile } from 'openai'

let client: OpenAI | undefined
let clientKey: string | undefined

// Recheck the credential on every access so a cleared key cannot reuse a cached client.
export function getOpenAIClient(userKey?: string): OpenAI {
  if (userKey !== undefined) {
    if (!userKey.trim()) throw new MissingModelClientCredentialError('OpenAI')
    return new OpenAI({
      apiKey: userKey,
      organization: null,
      project: null,
      maxRetries: 0,
      logLevel: 'off',
      fetch: getLongRunningExternalFetch(),
    })
  }
  const apiKey = process.env.OPENAI_API_KEY?.trim()
  if (!apiKey) throw new MissingModelClientCredentialError('OpenAI')
  if (!client || clientKey !== apiKey) {
    client = new OpenAI({ apiKey, fetch: getLongRunningExternalFetch() })
    clientKey = apiKey
  }
  return client
}

// Proxy to lazily initialize the client only when actually used
export default new Proxy({} as OpenAI, {
  get(_, prop) {
    return getReceiverBoundProperty(getOpenAIClient(), prop)
  },
})
