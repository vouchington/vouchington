import { OpenAIError } from 'openai'

/** A local client configuration failure, before any provider request can be sent. */
export class MissingModelClientCredentialError extends Error {
  constructor(provider: 'OpenAI') {
    super(`${provider} client credentials are not configured.`)
    this.name = 'MissingModelClientCredentialError'
  }
}

export function isMissingOpenAICredential(error: unknown) {
  return (
    error instanceof MissingModelClientCredentialError ||
    (error instanceof OpenAIError && error.message.startsWith('Missing credentials.'))
  )
}
