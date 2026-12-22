import { describe, expect, it } from 'vitest'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import { loadServiceModelSelection, modelRoutingConfig } from '../model-routing-config.mts'

describe('model routing config', () => {
  it('defaults every service to Haiku 5.5', async () => {
    await modelRoutingConfig.waitForInitialization()

    await expect(loadServiceModelSelection('appeal-resolution')).resolves.toEqual({
      provider: 'anthropic',
      model: 'claude-haiku-5-5',
    })
  })

  it('reads a switched service without a deploy', async () => {
    await modelRoutingConfig.waitForInitialization()
    const restore = overrideDynamicConfigFieldsForTest(modelRoutingConfig, {
      copyright_email_intake_provider: 'openai',
      copyright_email_intake_model: 'gpt-6-luna',
    })
    try {
      await expect(loadServiceModelSelection('copyright-email-intake')).resolves.toEqual({
        provider: 'openai',
        model: 'gpt-6-luna',
      })
      await expect(loadServiceModelSelection('report-judgement')).resolves.toMatchObject({
        provider: 'anthropic',
      })
    } finally {
      restore()
    }
  })
})

describe('Gemini text generation', () => {
  it('admits Gemini by default and rejects it while a developer has it off', async () => {
    const { geminiTextConfig } = await import('../gemini-config.mts')
    const { assertGeminiEnabled } = await import('../gemini-rollout.mts')
    await expect(assertGeminiEnabled()).resolves.toBeUndefined()
    const restore = overrideDynamicConfigFieldsForTest(geminiTextConfig, { enabled: false })
    try {
      await expect(assertGeminiEnabled()).rejects.toMatchObject({
        code: 'client-unavailable',
        retryClass: 'permanent',
      })
    } finally {
      restore()
    }
  })
})
