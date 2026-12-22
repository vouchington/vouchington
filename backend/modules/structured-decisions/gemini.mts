import {
  StructuredDecisionError,
  type StructuredDecisionRequest,
} from '@vouchington/ai/structured-decisions'

// https://aistudio.google.com/docs/decisions-api#limits
// Alias the entire namespace together so an existing q0 or c0 cannot collide.
export function geminiQuestions(request: StructuredDecisionRequest) {
  const alias = request.questions.some(q => !/^[A-Za-z0-9_-]{1,64}$/.test(q.id))
  const ids = new Map<string, { id: string; options?: Map<string, string> }>()
  const questions = Object.fromEntries(
    request.questions.map((q, index) => {
      const key = alias ? `q${index}` : q.id
      // Use a conservative subset of option keys. Preserve arbitrary labels as descriptions.
      let options: Map<string, string> | undefined
      if (q.type === 'choice') {
        const encode = q.criteria.some(value => !/^[A-Za-z0-9_:.-]{1,128}$/.test(value))
        options = new Map(q.criteria.map((value, i) => [encode ? `c${i}` : value, value]))
      }
      ids.set(key, { id: q.id, options })
      return [
        key,
        {
          type: q.type,
          instructions: q.question,
          criteria: options
            ? Object.fromEntries(options)
            : q.type === 'score'
              ? q.criteria.map(level => level.description)
              : undefined,
        },
      ]
    }),
  )
  return {
    questions,
    restoreAnswers(answers: unknown) {
      if (!record(answers))
        throw new StructuredDecisionError('invalid-response', 'Expected Gemini answers.')
      return Object.fromEntries(
        Object.entries(answers).map(([key, answer]) => {
          const { id, options } = lookup(ids, key)
          if (!record(answer))
            throw new StructuredDecisionError('invalid-response', 'Invalid Gemini answer.')
          if ('id' in answer && answer.id !== key)
            throw new StructuredDecisionError('invalid-response', 'Mismatched Gemini answer ID.')
          const restored = 'id' in answer ? { ...answer, id } : answer
          if (!options) return [id, restored]
          if (!record(answer.probabilities))
            throw new StructuredDecisionError('invalid-response', 'Missing Gemini probabilities.')
          return [
            id,
            {
              ...restored,
              choice: lookup(options, answer.choice),
              probabilities: Object.fromEntries(
                Object.entries(answer.probabilities).map(([option, p]) => [
                  lookup(options, option),
                  p,
                ]),
              ),
            },
          ]
        }),
      )
    },
  }
}

function lookup<T>(keys: Map<string, T>, key: unknown): T {
  const value = typeof key === 'string' ? keys.get(key) : undefined
  if (value === undefined)
    throw new StructuredDecisionError('invalid-response', 'Unexpected Gemini answer key.')
  return value
}

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}
