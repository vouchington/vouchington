import { GEMINI_DECISION_MODEL } from './openrouter.mts'
import { describe, expect, it } from 'vitest'
import { createTransportRequest } from './transport.mts'
import type { StructuredDecisionRequest } from '@vouchington/ai/structured-decisions'

const request: StructuredDecisionRequest = {
  state: 'State',
  questions: [{ id: 'q1', type: 'noul', question: 'Is it?' }],
}

describe('createTransportRequest model', () => {
  it('rejects an unsupported OpenRouter model', () => {
    expect(() => createTransportRequest('openrouter', 'test', request, 'google/chat')).toThrow(
      RangeError,
    )
  })
  it('encodes Gemini choices as a map and preserves score level order', () => {
    const { body } = createTransportRequest('gemini', 'test-key', {
      state: 'A sample',
      questions: [
        { id: 'category', type: 'choice', question: 'Which category?', criteria: ['one', 'two'] },
        {
          id: 'quality',
          type: 'score',
          question: 'How useful?',
          criteria: [
            { value: 0, description: 'low' },
            { value: 1, description: 'high' },
          ],
        },
      ],
    })
    expect(body.questions).toEqual({
      category: {
        type: 'choice',
        instructions: 'Which category?',
        criteria: { one: 'one', two: 'two' },
      },
      quality: { type: 'score', instructions: 'How useful?', criteria: ['low', 'high'] },
    })
  })
  it.each([
    ['openai', 'gpt-6-luna'],
    ['gemini', GEMINI_DECISION_MODEL],
  ] as const)(
    'asks the %s transport its own decision model unless the caller names one',
    (transport, model) => {
      expect(createTransportRequest(transport, 'key', request).body.model).toBe(model)
    },
  )

  it.each(['openai', 'gemini'] as const)(
    'asks the classifier row model on the %s transport',
    transport => {
      expect(createTransportRequest(transport, 'key', request, 'row-model').body.model).toBe(
        'row-model',
      )
    },
  )
})
