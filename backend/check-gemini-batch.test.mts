import { describe, expect, it, onTestFinished } from 'vitest'
import { checkGeminiBatch } from './check-gemini-batch.mts'

import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import { geminiTextConfig } from '@services/ai-usage/gemini-config'

describe('local Gemini batch smoke check', () => {
  it('requires an explicit model', async () => {
    await expect(checkGeminiBatch(undefined)).rejects.toThrow('Pass the Gemini model')
  })

  it('reads a fake prediction with batch usage and restores the environment', async () => {
    onTestFinished(overrideDynamicConfigFieldsForTest(geminiTextConfig, { enabled: true }))
    const original = process.env.VERTEX_PROJECT_ID
    await expect(checkGeminiBatch('gemini-3.5-flash')).resolves.toMatchObject({
      serviceTier: 'batch',
      output: 1,
      usage: { inputTokens: 1, outputTokens: 1 },
    })
    expect(process.env.VERTEX_PROJECT_ID).toBe(original)
  })
})
