import { describe, expect, it } from 'vitest'
import { modelFieldName, providerFieldName } from '@modules/model-providers/routing'
import { dynamicConfigRegistry } from './registry.mts'
import type { DynamicConfigFields } from '@vouchington/dynamic-config'

function entry() {
  const registered = dynamicConfigRegistry.get('ai-model-routing')
  if (!registered?.validate) throw new Error('ai-model-routing is not registered')
  return registered
}

function defaults(): DynamicConfigFields {
  return { ...entry().config.defaultFields }
}

describe('ai-model-routing registry entry', () => {
  it('defaults direct routes to Haiku 5.5', () => {
    const fields = defaults()
    expect(fields[providerFieldName('report-judgement')]).toBe('anthropic')
    expect(fields[modelFieldName('report-judgement')]).toBe('claude-haiku-5-5')
    expect(() => entry().validate?.(fields)).not.toThrow()
  })

  describe.each(['autotagger_agent', 'story_post'])('%s override', prefix => {
    const family = `${prefix}_model_class`
    const version = `${prefix}_model_version`
    it('inherits by default and accepts a priced class with or without a pin', () => {
      expect(defaults()).toMatchObject({ [family]: '', [version]: '' })
      for (const pin of ['', '6']) {
        const fields = { ...defaults(), [family]: 'openai/luna', [version]: pin }
        expect(() => entry().validate?.(fields)).not.toThrow()
      }
    })

    it.each([
      ['', '6'],
      ['unknown', ''],
      ['openai/luna', '5.5'],
    ])('rejects class "%s" with version "%s"', (modelClass, pin) => {
      const fields = { ...defaults(), [family]: modelClass, [version]: pin }
      expect(() => entry().validate?.(fields)).toThrow(/version|priced/)
    })
  })

  it('is editable by developers only and describes every field', () => {
    const registered = entry()
    expect(registered.access.update_roles).toEqual(['developer'])
    for (const name of Object.keys(registered.config.fieldTypes)) {
      expect(registered.fields[name]?.description).toBeTruthy()
    }
  })

  it('accepts switching a service to a priced OpenAI model', () => {
    const fields = {
      ...defaults(),
      [providerFieldName('chat-generate-title')]: 'openai',
      [modelFieldName('chat-generate-title')]: 'gpt-6-luna',
    }
    expect(() => entry().validate?.(fields)).not.toThrow()
  })

  it.each([
    [
      'an unknown provider',
      { provider: 'google', model: 'claude-haiku-5-5' },
      /provider must be one of/,
    ],
    [
      'a model from the other provider',
      { provider: 'anthropic', model: 'gpt-6-luna' },
      /priced anthropic model/,
    ],
    ['an unpriced model', { provider: 'openai', model: 'gpt-9' }, /priced openai model/],
  ])('rejects %s', (_name, selection, message) => {
    const fields = {
      ...defaults(),
      [providerFieldName('dispute-resolution')]: selection.provider,
      [modelFieldName('dispute-resolution')]: selection.model,
    }
    expect(() => entry().validate?.(fields)).toThrow(message)
    expect(() => entry().validate?.(fields)).toThrow(/^dispute-resolution: /)
  })
})
