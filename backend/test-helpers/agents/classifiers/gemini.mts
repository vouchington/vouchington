import { GEMINI_DECISION_MODEL } from '@modules/structured-decisions'
import { expect, onTestFinished } from 'vitest'
import { geminiTextConfig } from '../../../services/ai-usage/gemini-config.mts'
import { overrideDynamicConfigFieldsForTest } from '../../dynamic-config.mts'
import { failing } from '../../classifier-provider-failure-scenarios.mts'

export async function geminiSelection(enabled = true) {
  await geminiTextConfig.waitForInitialization()
  onTestFinished(overrideDynamicConfigFieldsForTest(geminiTextConfig, { enabled }))
  return { provider: 'gemini' as const, model: GEMINI_DECISION_MODEL }
}
export async function geminiOutage(enabled = true) {
  const selection = await geminiSelection(enabled)
  const fetch = failing(503, { message: 'unavailable' })
  return {
    selection,
    options: { apiKey: 'test-key', fetch },
    async expectDisabled(call: Promise<unknown>) {
      await expect(call).resolves.toBe('terminal')
      expect(fetch).not.toHaveBeenCalled()
    },
    async expectFailure(call: Promise<unknown>) {
      await expect(call).rejects.toMatchObject({
        code: 'provider-error',
        status: 503,
        retryClass: 'transient',
      })
      expect(fetch).toHaveBeenCalledExactlyOnceWith(
        'https://generativelanguage.googleapis.com/v1beta/decisions',
        expect.anything(),
      )
    },
  }
}
