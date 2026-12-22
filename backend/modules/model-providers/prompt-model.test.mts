import { GEMINI_DECISION_MODEL } from '@modules/structured-decisions/openrouter'
import { describe, expect, it } from 'vitest'
import {
  resolveDecisionModel,
  resolvePromptModel,
  resolveTextPromptModel,
} from './prompt-model.mts'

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
    expect(resolveDecisionModel('gemini/decision', '2')).toEqual({
      modelName: GEMINI_DECISION_MODEL,
      modelProvider: 'gemini',
    })
    expect(() => resolveDecisionModel('gemini/decision', '3')).toThrow(RangeError)
    expect(() => resolveDecisionModel('gemini/flash', null)).toThrow(RangeError)
    expect(() => resolveDecisionModel('claude/haiku', null)).toThrow(RangeError)
  })
  it('keeps the Decisions-only model out of text generation', () => {
    expect(() => resolveTextPromptModel('gemini/decision', null)).toThrow(RangeError)
    expect(resolveTextPromptModel('gemini/flash', null).provider).toBe('gemini')
  })
  it('never substitutes latest for an unknown pin or family', () => {
    expect(() => resolvePromptModel('claude/haiku', '6')).toThrow(RangeError)
    expect(() => resolvePromptModel('unknown', null)).toThrow(RangeError)
  })
})
