import { describe, expect, it } from 'vitest'
import {
  DEFAULT_MODEL_SELECTION,
  describeInvalidModelSelection,
  DIRECT_SERVICE_SLUGS,
  PROMPT_SERVICE_SLUGS,
  MODEL_SERVICE_SLUGS,
  promptOverrideFieldName,
  modelFieldName,
  providerFieldName,
} from './routing.mts'

describe('describeInvalidModelSelection', () => {
  it('accepts the default and a priced model of each provider', () => {
    expect(
      describeInvalidModelSelection(
        DEFAULT_MODEL_SELECTION.provider,
        DEFAULT_MODEL_SELECTION.model,
      ),
    ).toBeNull()
    expect(describeInvalidModelSelection('openai', 'gpt-6-luna')).toBeNull()
    expect(describeInvalidModelSelection('gemini', 'gemini-3.5-flash')).toBeNull()
  })

  it('rejects an unknown provider, a model of the other provider and an unpriced model', () => {
    expect(describeInvalidModelSelection('gemini', 'gemini-3.1-pro-preview')).toMatch(
      /priced gemini/,
    )
    expect(describeInvalidModelSelection('google', 'gemini')).toMatch(/provider must be one of/)
    expect(describeInvalidModelSelection('anthropic', 'gpt-6-luna')).toMatch(
      /priced anthropic model/,
    )
    expect(describeInvalidModelSelection('openai', 'claude-haiku-5-5')).toMatch(
      /priced openai model/,
    )
    expect(describeInvalidModelSelection('openai', 'gpt-9')).toMatch(/priced openai model/)
    expect(describeInvalidModelSelection('openai', undefined)).toMatch(/priced openai model/)
  })
})

describe('service field names', () => {
  it('derives unique underscore field names from every service slug', () => {
    const names = DIRECT_SERVICE_SLUGS.flatMap(slug => [
      providerFieldName(slug),
      modelFieldName(slug),
    ])
    for (const slug of PROMPT_SERVICE_SLUGS) names.push(promptOverrideFieldName(slug))
    expect(new Set(names).size).toBe(MODEL_SERVICE_SLUGS.length + DIRECT_SERVICE_SLUGS.length)
    expect(providerFieldName('copyright-email-intake')).toBe('copyright_email_intake_provider')
  })
})
