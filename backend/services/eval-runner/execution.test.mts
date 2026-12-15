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
    bounds: { default: { lower: 0.25, upper: 0.75 }, candidates: {} },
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
  it('refuses classifier JSON requests before batching', async () => {
    await expect(
      prepareEvalRequest('Classify', { ...example().snapshot, grader_kind: 'classifier' }),
    ).rejects.toThrow('Classifier evals require Decisions')
  })
  it('grades the exact selected set with strict bounds, retaining all probabilities and community billing', async () => {
    const input = example()
    const community = await insertTestCommunity({ createdById: (await createTestUser()).id })
    const output = {
      scores: [
        { key: 'b', probability: 0.2 },
        { key: 'a', probability: 0.8 },
      ],
    }
    const attempt = await finishEvalAttempt({
      ...input,
      communityId: community.id,
      result: { result: { ...response(), output } },
    })
    expect(attempt).toMatchObject({
      eval_case_id: input.snapshot.id,
      prompt_version_id: input.promptVersionId,
      passed: true,
      candidate_scores: { a: 0.8, b: 0.2 },
      cost_microunits: 20,
    })
    expect(await findAiUsageRecordForCommunity(community.id, 'eval')).toMatchObject({
      cost_microunits: '20',
      model: 'gpt-6-luna',
    })
    for (const borderline of [
      [
        { key: 'a', probability: 0.75 },
        { key: 'b', probability: 0.2 },
      ],
      [
        { key: 'a', probability: 0.8 },
        { key: 'b', probability: 0.25 },
      ],
      [
        { key: 'a', probability: 0.8 },
        { key: 'b', probability: 0.8 },
      ],
    ]) {
      const failed = await finishEvalAttempt({
        ...input,
        result: { result: { ...response(), output: { scores: borderline } } },
      })
      expect(failed.passed).toBe(false)
    }
  })

  it('retains batch error coordinates and codes on a failed attempt', async () => {
    const diagnostic = {
      batchId: 'batch-id',
      customId: 'case-id',
      errors: [{ line: 3, code: 'invalid_request' }],
    }
    const attempt = await finishEvalAttempt({
      ...example(),
      result: { error: 'provider', diagnostic },
    })
    expect(attempt).toMatchObject({
      passed: null,
      error_kind: 'provider',
      grader_detail: { diagnostic },
      raw_output: null,
    })
  })

  it('keeps unpriced billing visible alongside failure details', async () => {
    const attempt = await finishEvalAttempt({
      ...example(),
      detail: { reason: 'retired' },
      result: { error: 'cancelled', billed: { ...response(), model: 'unknown-price' } },
    })
    expect(attempt.grader_detail).toEqual({ reason: 'retired', unpriced: true })
  })

  it('classifies unbilled pilot errors without persisting provider text', () => {
    const refusal = new ModelProviderError('refusal', 'private response', {
      retryClass: 'permanent',
    })
    expect(evalPilotFailure(refusal)).toEqual({ error: 'invalid_output' })
    const timeout = new Error('private request')
    timeout.name = 'TimeoutError'
    expect(evalPilotFailure(timeout)).toEqual({ error: 'timeout' })
    expect(evalPilotFailure(new Error('private transport details'))).toEqual({ error: 'provider' })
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

  it('rejects choice outputs omitting the none score as invalid_output', async () => {
    const base = example()
    const attempt = await finishEvalAttempt({
      ...base,
      primitive: 'choice',
      snapshot: { ...base.snapshot, grader_kind: 'classifier' },
      result: {
        result: {
          ...response(),
          output: {
            choice: 'a',
            scores: [
              { key: 'a', probability: 0.9 },
              { key: 'b', probability: 0.1 },
            ],
          },
        },
      },
    })
    expect(attempt).toMatchObject({ error_kind: 'invalid_output', passed: null, raw_output: null })
  })

  it('resolves distinct effective bounds when cases reuse a key for different candidates', async () => {
    const c1 = randomUUID()
    const c2 = randomUUID()
    const bounds = {
      default: { lower: 0.25, upper: 0.75 },
      candidates: {},
      by_candidate_id: {
        [c1]: { lower: 0.2, upper: 0.7, candidate_id: c1, threshold_id: randomUUID() },
        [c2]: { lower: 0.2, upper: 0.9, candidate_id: c2, threshold_id: randomUUID() },
      },
    }
    const base = example()
    const run = (candidateId: string) =>
      finishEvalAttempt({
        ...base,
        bounds,
        snapshot: {
          ...base.snapshot,
          grader_kind: 'classifier',
          expected_labels: ['a'],
          candidate_snapshot: [{ key: 'a', candidateId, title: 'T', body: 'B' }],
        },
        result: { result: { ...response(), output: { scores: [{ key: 'a', probability: 0.8 }] } } },
      })
    expect((await run(c1)).passed).toBe(true)
    expect((await run(c2)).passed).toBe(false)
  })
})
