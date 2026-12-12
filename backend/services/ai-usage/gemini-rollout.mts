import { ModelProviderError } from '@vouchington/ai/providers'

import { geminiTextConfig } from './gemini-config.mts'

export async function assertGeminiEnabled(): Promise<void> {
  await geminiTextConfig.waitForInitialization()
  if (!geminiTextConfig.getFields().enabled)
    throw new ModelProviderError('client-unavailable', 'Gemini text generation is disabled', {
      retryClass: 'permanent',
    })
}
