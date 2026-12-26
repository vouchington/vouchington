import { describe, expect, it } from 'vitest'
import { Response } from 'undici/index.js'
import { createStructuredDecisionClient } from './client.mts'

const request = {
  state: 'A trip',
  questions: [
    { id: 'topic:road-trips', type: 'noul', question: 'A trip?' },
    { id: 'topic_road-trips', type: 'noul', question: 'A road?' },
    { id: 'q0', type: 'choice', question: 'Where?', criteria: ['c0', 'a'.repeat(129), ' spaced '] },
  ],
} as const

describe('Gemini decision keys', () => {
  it('round trips colliding candidate IDs and choice probabilities in arbitrary answer order', async () => {
    const client = createStructuredDecisionClient({
      transport: 'gemini',
      apiKey: 'test',
      fetch: async (_url, init) => {
        if (typeof init?.body !== 'string') throw new Error('Expected JSON')
        const body = JSON.parse(init.body) as {
          questions: Record<string, { criteria?: Record<string, string> }>
        }
        expect(Object.keys(body.questions)).toEqual(['q0', 'q1', 'q2'])
        expect(body.questions.q2?.criteria).toEqual({
          c0: 'c0',
          c1: 'a'.repeat(129),
          c2: ' spaced ',
        })
        return Response.json({
          answers: {
            q2: {
              type: 'choice',
              choice: 'c1',
              confidence: 0.7,
              probabilities: { c2: 0.2, c0: 0.1, c1: 0.7 },
            },
            q1: { type: 'noul', noul: 0.1 },
            q0: { type: 'noul', noul: 0.9 },
          },
        })
      },
    })
    const result = await client.decide(request)
    expect(result.answers).toMatchObject([
      { id: 'topic:road-trips', probability: 0.9 },
      { id: 'topic_road-trips', probability: 0.1 },
      {
        id: 'q0',
        choice: 'a'.repeat(129),
        probabilities: { c0: 0.1, ['a'.repeat(129)]: 0.7, ' spaced ': 0.2 },
      },
    ])
  })
  it.each([
    { name: 'missing answer map', answers: null },
    { name: 'malformed answer', answers: { q0: null } },
    {
      name: 'contradictory embedded ID',
      answers: { q0: { id: 'other', type: 'noul', noul: 0.9 } },
    },
    {
      name: 'missing probabilities',
      answers: { q2: { type: 'choice', choice: 'c0', confidence: 1 } },
    },
    {
      name: 'unknown probability key',
      answers: {
        q2: {
          type: 'choice',
          choice: 'c0',
          confidence: 1,
          probabilities: { c0: 1, c1: 0, unknown: 0 },
        },
      },
    },
    {
      name: 'unknown choice',
      answers: {
        q2: {
          type: 'choice',
          choice: 'unknown',
          confidence: 1,
          probabilities: { c0: 1, c1: 0, c2: 0 },
        },
      },
    },
  ])('rejects $name even with readable billed usage', async ({ answers }) => {
    const body =
      answers === null
        ? null
        : {
            q0: { type: 'noul', noul: 0.8 },
            q1: { type: 'noul', noul: 0.1 },
            q2: {
              type: 'choice',
              choice: 'c0',
              confidence: 1,
              probabilities: { c0: 1, c1: 0, c2: 0 },
            },
            ...answers,
          }
    const billed: number[] = []
    const client = createStructuredDecisionClient({
      transport: 'gemini',
      apiKey: 'test',
      hooks: {
        onBilledResponse: async response => {
          billed.push(response.usage.input_tokens)
        },
      },
      fetch: async () => Response.json({ answers: body, usage: { total_input_tokens: 42 } }),
    })
    await expect(client.decide(request)).rejects.toMatchObject({ code: 'invalid-response' })
    expect(billed).toEqual([42])
  })
  it.each([{}, { 'topic:road-trips': { type: 'noul', noul: 0.8 } }])(
    'rejects missing or unsent IDs %j',
    async answers => {
      const client = createStructuredDecisionClient({
        transport: 'gemini',
        apiKey: 'test',
        fetch: async () => Response.json({ answers }),
      })
      await expect(
        client.decide({ ...request, questions: [request.questions[0]] }),
      ).rejects.toMatchObject({ code: 'invalid-response' })
    },
  )
})
