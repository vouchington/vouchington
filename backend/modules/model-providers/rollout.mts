import { ModelProviderError } from '@vouchington/ai/providers'

export async function assertGeminiEnabled(): Promise<void> {
  const { geminiTextConfig } = await import('./gemini-config.mts')
  await geminiTextConfig.waitForInitialization()
  if (!geminiTextConfig.getFields().enabled)
    throw new ModelProviderError('client-unavailable', 'Gemini text generation is disabled', {
      retryClass: 'permanent',
    })
}
