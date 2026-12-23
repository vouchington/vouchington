import { ModelProviderError } from '@vouchington/ai/providers'

import { geminiConfig } from './gemini-config.mts'

export async function assertGeminiEnabled(): Promise<void> {
  await geminiConfig.waitForInitialization()
  if (!geminiConfig.getFields().enabled)
    throw new ModelProviderError('client-unavailable', 'Gemini calls are disabled', {
      retryClass: 'permanent',
    })
}
