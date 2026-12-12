import { describe, expect, it } from 'vitest'
import { resolveDecisionModel, resolvePromptModel } from './prompt-model.mts'

describe('prompt models', () => {
  it.each([null, '', '  ', '5.5'])('resolves Haiku version %s', version => {
    expect(resolvePromptModel('claude/haiku', version)).toEqual({
      provider: 'anthropic',
      model: 'claude-haiku-5-5',
    })
  })
  it('resolves priced structured decisions', () => {
    expect(resolveDecisionModel('openai/luna', '6')).toEqual({
      modelName: 'gpt-6-luna',
      modelProvider: 'openai',
    })
    expect(() => resolveDecisionModel('claude/haiku', null)).toThrow(RangeError)
  })
  it('never substitutes latest for an unknown pin or family', () => {
    expect(() => resolvePromptModel('claude/haiku', '6')).toThrow(RangeError)
    expect(() => resolvePromptModel('unknown', null)).toThrow(RangeError)
  })
})
