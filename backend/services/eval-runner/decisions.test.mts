import { GEMINI_DECISION_MODEL } from '@modules/structured-decisions/openrouter'
import { createProviderReplay } from '@vouchington/server-utils/provider-replay'
import { loadRecordedResponse } from '../../test-helpers/recorded-response.mts'
import type { StructuredDecisionFetch } from '@modules/structured-decisions'
import {
  makeOpenAIStructuredDecisionBody,
  makeStructuredDecisionResponse,
} from '@voucha/test-helpers/structured-decisions-fixtures'
import { describe, expect, it, vi } from 'vitest'
import { prepareEvalDecision, runEvalDecision } from './decisions.mts'
import { gradeClassifierOutput } from './classifier-grader.mts'

function frozenCase() {
  return {
    id: 'case',
    input_snapshot: { title: 'Frozen subject', body: 'Bread and butter.' },
    candidate_snapshot: [
      { key: 'bread', title: 'Bread', body: 'Does it mention bread?' },
      { key: 'jam', title: 'Jam', body: 'Does it mention jam?' },
    ],
    expected_labels: ['answer-must-stay-private'],
  }
}

describe('classifier Decisions evals', () => {
  it.each(['noul', 'choice', 'score'] as const)(
    'grades Gemini %s at both probability endpoints',
    async primitive => {
      const snapshot = { ...frozenCase(), expected_labels: ['bread'] }
      const request = await prepareEvalDecision('Classify', snapshot, false, primitive)
      const legend = ['does not apply', 'applies']
      const answers = {
        noul: { bread: { type: 'noul', noul: 1 }, jam: { type: 'noul', noul: 0 } },
        choice: {
          choice: {
            type: 'choice',
            choice: 'bread',
            confidence: 1,
            probabilities: { bread: 1, jam: 0, none: 0 },
          },
        },
        score: {
          bread: { type: 'score', score: 1, legend, probabilities: { 0: 0, 1: 1 }, confidence: 1 },
          jam: { type: 'score', score: 0, legend, probabilities: { 0: 1, 1: 0 }, confidence: 1 },
        },
      }
      const response = await runEvalDecision(GEMINI_DECISION_MODEL, request, {
        apiKey: 'gemini-test',
        fetch: async () =>
          makeStructuredDecisionResponse({
            answers: answers[primitive],
            usage: { total_input_tokens: 100, total_output_tokens: 0, total_tokens: 100 },
          }),
      })
      if ('error' in response) throw new Error(response.error)
      expect(
        gradeClassifierOutput(primitive, snapshot, response.result.output, {
          default: { lower: 0.25, upper: 0.75 },
          candidates: {},
        }),
      ).toMatchObject({ passed: true, candidate_scores: { bread: 1, jam: 0 } })
    },
  )

  it('sends Gemini input and keyed questions and records direct input usage', async () => {
    // Scrubbed quickstart response from https://aistudio.google.com/docs/decisions-api.md
    const replay = createProviderReplay()
    replay.respondWith(loadRecordedResponse('gemini/decisions.http'))
    const request = await prepareEvalDecision('Check {{candidate}}', {
      ...frozenCase(),
      candidate_snapshot: [
        { key: 'is_damaged', title: 'Damage', body: 'Did the item arrive damaged?' },
      ],
    })
    const result = await runEvalDecision(GEMINI_DECISION_MODEL, request, {
      fetch: async (url, init) => {
        expect(init?.headers).toMatchObject({ 'x-goog-api-key': 'gemini-test' })
        const response = await replay.fetch(url, {
          method: init?.method,
          body: typeof init?.body === 'string' ? init.body : undefined,
        })
        return makeStructuredDecisionResponse(await response.json(), response.status)
      },
      apiKey: 'gemini-test',
    })
    replay.assertDrained()
    expect(replay.requests[0]?.url).toBe(
      'https://generativelanguage.googleapis.com/v1beta/decisions',
    )
    expect(replay.requests[0]?.json()).toEqual({
      model: GEMINI_DECISION_MODEL,
      input: request.state,
      questions: Object.fromEntries(
        request.questions.map(q => [q.id, { type: 'noul', instructions: q.question }]),
      ),
    })
    expect(result).toMatchObject({
      result: {
        provider: 'gemini',
        transport: 'direct',
        model: GEMINI_DECISION_MODEL,
        serviceTier: 'gemini-api',
        usage: { inputTokens: 100, outputTokens: 0 },
        output: { scores: [{ key: 'is_damaged', probability: 0.99 }] },
      },
    })
  })
  it.each([
    [`google/${GEMINI_DECISION_MODEL}`, 'gemini', 0.0001],
    ['typesafe/jev-1.13', 'typesafe', 0.000042],
    ['typesafe/jev-1.14', 'typesafe', 0.000042],
  ] as const)('routes %s over personal OpenRouter Decisions', async (model, provider, cost) => {
    const request = await prepareEvalDecision('Classify', frozenCase())
    const fetch = vi.fn<StructuredDecisionFetch>(async () =>
      makeStructuredDecisionResponse({
        model,
        answers: { bread: { type: 'noul', noul: 0.9 }, jam: { type: 'noul', noul: 0.1 } },
        usage: { input_tokens: 1000, output_tokens: 0 },
      }),
    )
    const result = await runEvalDecision(model, request, { fetch, apiKey: 'test-key' })
    expect(fetch).toHaveBeenCalledExactlyOnceWith(
      'https://openrouter.ai/api/v1/decisions',
      expect.objectContaining({
        headers: expect.objectContaining({ authorization: 'Bearer test-key' }),
      }),
    )
    expect(result).toMatchObject({
      result: {
        provider,
        transport: 'openrouter',
        model,
        usage: { reportedCostUsd: expect.closeTo(cost, 9) },
      },
    })
  })
  it('rejects a chat model before sending an OpenRouter credential', async () => {
    const fetch = vi.fn<StructuredDecisionFetch>()
    const request = await prepareEvalDecision('Classify', frozenCase())
    await expect(
      runEvalDecision('google/gemini-3.5-flash', request, { apiKey: 'test-key', fetch }),
    ).rejects.toThrow('Unsupported decision model')
    expect(fetch).not.toHaveBeenCalled()
  })
  it('submits the frozen subject and versioned predicates and uses Decisions billing', async () => {
    const request = await prepareEvalDecision('Does it discuss {{candidate}}?', frozenCase())
    const fetch = vi.fn<StructuredDecisionFetch>().mockResolvedValue(
      makeStructuredDecisionResponse(
        makeOpenAIStructuredDecisionBody({
          id: 'decision-test',
          answers: [
            { type: 'predicate', name: 'jam', probability: 0.04 },
            { type: 'predicate', name: 'bread', probability: 0.96 },
          ],
        }),
      ),
    )
    const result = await runEvalDecision('gpt-6-luna', request, { apiKey: 'test-key', fetch })
    const [url, init] = fetch.mock.calls[0]!
    expect(url).toBe('https://api.openai.com/v1/decisions')
    expect(init?.signal).toBeInstanceOf(AbortSignal)
    expect(init?.body).not.toContain('answer-must-stay-private')
    expect(JSON.parse(init?.body as string)).toMatchObject({
      input: expect.stringContaining('Bread and butter.'),
      questions: [
        { name: 'bread', type: 'predicate', instructions: 'Does it discuss Bread?' },
        { name: 'jam', type: 'predicate', instructions: 'Does it discuss Jam?' },
      ],
    })
    expect(result).toMatchObject({
      result: {
        responseId: 'decision-test',
        transport: 'direct',
        serviceTier: 'default',
        usage: { inputTokens: 40, outputTokens: 0 },
        output: {
          scores: [
            { key: 'bread', probability: 0.96 },
            { key: 'jam', probability: 0.04 },
          ],
        },
      },
    })
  })

  it('reserves caption and structured moderation text for moderation predicates', async () => {
    const original = frozenCase()
    const snapshot = {
      ...original,
      input_snapshot: {
        ...original.input_snapshot,
        moderation_texts: ['Bonus requirements', 'Image 1 caption: sunset'],
      },
    }
    const tagging = await prepareEvalDecision('Discusses {{candidate}}?', snapshot)
    const moderation = await prepareEvalDecision('Violates {{candidate}}?', snapshot, true)
    expect(tagging.state).not.toContain('Bonus requirements')
    expect(tagging.state).not.toContain('sunset')
    expect(moderation.state).toContain('Bonus requirements')
    expect(moderation.state).toContain('Image 1 caption: sunset')
    expect(moderation.questions[0]?.question).toContain('Does it mention bread?')
  })

  it('applies the RSS sanitizer to a frozen feed body without reading the source', async () => {
    const snapshot = frozenCase()
    snapshot.input_snapshot.body = '<p>Frozen feed body</p>'
    const rss = {
      ...snapshot,
      input_snapshot: { ...snapshot.input_snapshot, rss_media_type: 'video' },
    }
    const request = await prepareEvalDecision('Discusses {{candidate}}?', rss)
    expect(request.state).toContain('Frozen feed body')
    expect(request.state).not.toContain('<p>')
    expect(request.state).toContain('rss_feed')
    expect(request.state).toContain('video')
  })

  it('keeps a fixed policy outside the sanitized subject and asks only frozen questions', async () => {
    const request = await prepareEvalDecision('Apply this policy', frozenCase())
    expect(request.state).toContain('Apply this policy')
    expect(request.state).toContain('Title: Frozen subject')
    expect(request.questions).toMatchObject([
      { id: 'bread', type: 'noul', question: 'Does it mention bread?' },
      { id: 'jam', type: 'noul', question: 'Does it mention jam?' },
    ])
    expect(JSON.stringify(request)).not.toContain('answer-must-stay-private')
  })

  it('rejects missing questions, malformed keys and ambiguous templates before dispatch', async () => {
    const snapshot = frozenCase()
    await expect(
      prepareEvalDecision('Policy', { ...snapshot, candidate_snapshot: [] }),
    ).rejects.toThrow(TypeError)
    await expect(prepareEvalDecision('{{candidate}} or {{candidate}}', snapshot)).rejects.toThrow(
      TypeError,
    )
    snapshot.candidate_snapshot[0]!.key = 'two words'
    await expect(prepareEvalDecision('Policy', snapshot)).rejects.toThrow(TypeError)
  })

  it('retains billed usage on invalid answers even when Decisions omits an id', async () => {
    const request = await prepareEvalDecision('Policy', frozenCase())
    const fetch = vi
      .fn<StructuredDecisionFetch>()
      .mockResolvedValue(
        makeStructuredDecisionResponse(makeOpenAIStructuredDecisionBody({ answers: [] })),
      )
    const result = await runEvalDecision('gpt-6-luna', request, { apiKey: 'test-key', fetch })
    expect(result).toMatchObject({
      error: 'invalid_output',
      billed: { responseId: expect.any(String), usage: { inputTokens: 40, outputTokens: 0 } },
    })
  })

  it('does not dispatch when the final admission check refuses the call', async () => {
    const request = await prepareEvalDecision('Policy', frozenCase())
    const fetch = vi.fn<StructuredDecisionFetch>()
    const refusal = new Error('admission refused')
    await expect(
      runEvalDecision('gpt-6-luna', request, {
        apiKey: 'test-key',
        fetch,
        beforeAttempt: async () => {
          throw refusal
        },
      }),
    ).rejects.toBe(refusal)
    expect(fetch).not.toHaveBeenCalled()
  })
})
