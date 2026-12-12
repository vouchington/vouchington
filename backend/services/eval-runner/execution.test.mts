import { randomUUID } from 'node:crypto'
import { ModelProviderError } from '@vouchington/ai/providers'
import { describe, expect, it } from 'vitest'
import { findAiUsageRecordForCommunity } from '../../test-helpers/entities/ai-usage.mts'
import { insertTestCommunity } from '../../test-helpers/entities/communities.mts'
import { createTestUser } from '../../test-helpers/entities/users.mts'
import { evalPilotFailure, finishEvalAttempt, prepareEvalRequest } from './execution.mts'

function example() {
  return {
    snapshot: {
      id: randomUUID(),
      input_snapshot: { title: 'Captured title', body: 'Captured body' },
      candidate_snapshot: [
        { key: 'a', title: 'First title', body: 'First body' },
        { key: 'b', title: 'Next title', body: 'Next body' },
      ],
      expected_labels: ['a'],
    },
    promptVersionId: randomUUID(),
    attemptNumber: 1,
    threshold: 0.7,
    byo: false,
    communityId: null,
  }
}

function response() {
  return {
    provider: 'openai',
    transport: 'direct',
    model: 'gpt-6-luna',
    responseId: randomUUID(),
    serviceTier: 'default',
    usage: {
      inputTokens: 100,
      outputTokens: 20,
      cacheReadTokens: 0,
      cacheWrite5mTokens: 0,
      cacheWrite1hTokens: 0,
      reasoningOutputTokens: 0,
    },
  }
}

describe('eval execution', () => {
  it('keeps captured input and candidates out of instructions and omits the expected answer', async () => {
    const { snapshot } = example()
    snapshot.expected_labels = ['hidden-answer']
    const request = await prepareEvalRequest('Version-specific policy', snapshot)
    expect(request.instructions).toContain('Version-specific policy')
    expect(request.instructions).not.toContain('Captured')
    expect(request.instructions).not.toContain('First title')
    expect(request.input).toContain('Captured body')
    expect(request.input).toContain('First title')
    expect(request.input).toContain('Next body')
    expect(request.input).not.toContain('hidden-answer')
    expect(request.instructions).not.toContain('hidden-answer')
    const a = { key: 'a', probability: 1 }
    for (const scores of [
      [a],
      [a, a],
      [a, { key: 'b', probability: -1 }],
      [a, { key: 'c', probability: 0 }],
    ]) {
      expect(() => request.parse({ scores })).toThrow(Error)
    }
  })

  it('renders a production classifier question for every frozen candidate in the user turn', async () => {
    const { snapshot } = example()
    const request = await prepareEvalRequest('Does it discuss {{candidate}}?', snapshot)
    expect(request.input).toContain('Does it discuss First title?')
    expect(request.input).toContain('Does it discuss Next title?')
    expect(request.instructions).not.toContain('First title')
    expect(request.instructions).not.toContain('{{candidate}}')
    await expect(
      prepareEvalRequest('Does it discuss {{candidate}}?', { ...snapshot, candidate_snapshot: [] }),
    ).rejects.toThrow(TypeError)
  })

  it('grades the exact selected set, retaining all probabilities and community billing', async () => {
    const input = example()
    const community = await insertTestCommunity({ createdById: (await createTestUser()).id })
    const request = await prepareEvalRequest('Apply policy', input.snapshot)
    const output = request.parse({
      scores: [
        { key: 'b', probability: 0.69 },
        { key: 'a', probability: 0.7 },
      ],
    })
    const attempt = await finishEvalAttempt({
      ...input,
      communityId: community.id,
      result: { result: { ...response(), output } },
    })
    expect(attempt).toMatchObject({
      eval_case_id: input.snapshot.id,
      prompt_version_id: input.promptVersionId,
      passed: true,
      candidate_scores: { a: 0.7, b: 0.69 },
      cost_microunits: 20,
    })
    expect(await findAiUsageRecordForCommunity(community.id, 'eval')).toMatchObject({
      cost_microunits: '20',
      model: 'gpt-6-luna',
    })
    const extra = await finishEvalAttempt({
      ...input,
      threshold: 0.6,
      result: { result: { ...response(), output } },
    })
    expect(extra.passed).toBe(false)
  })

  it('accounts for billed unusable pilot answers without storing error messages', async () => {
    const community = await insertTestCommunity({ createdById: (await createTestUser()).id })
    const error = new ModelProviderError('invalid-response', 'private input', {
      retryClass: 'permanent',
      billedResponse: response(),
    })
    const attempt = await finishEvalAttempt({
      ...example(),
      communityId: community.id,
      byo: true,
      result: evalPilotFailure(error),
    })
    expect(attempt).toMatchObject({
      error_kind: 'invalid_output',
      passed: null,
      raw_output: null,
      cost_microunits: 20,
    })
    expect(JSON.stringify(attempt)).not.toContain('private input')
    expect(await findAiUsageRecordForCommunity(community.id, 'eval-byo')).toMatchObject({
      cost_microunits: '20',
    })
    expect(await findAiUsageRecordForCommunity(community.id, 'eval')).toBeNull()
  })
})
