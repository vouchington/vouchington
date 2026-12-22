import { loadEvalJobActor } from '../../services/evals/authorization.mts'
import { randomUUID } from 'node:crypto'
import { evalConfig } from '../../services/evals/config.mts'
import { addEvalCase, listEvalRuns, listEvalAttempts } from '../../services/evals/index.mts'
import { createEvalSet } from '../../services/evals/sets.mts'
import { overrideDynamicConfigFieldsForTest } from '../dynamic-config.mts'
import { expect, onTestFinished } from 'vitest'
import { createClassifierFixture } from '../data-stores/psql/classifiers.mts'
import { removeEvalSet } from '../data-stores/psql/eval-runs.mts'
import { createEvalPrompt } from '../data-stores/psql/eval-runner.mts'
import { createTestUser } from './users.mts'

export async function setup(
  custom = false,
  provider: 'openai' | 'anthropic' | 'gemini' | 'flash' = 'anthropic',
  required = false,
  graderKind: 'classifier' | 'story_choice' = 'classifier',
) {
  onTestFinished(overrideDynamicConfigFieldsForTest(evalConfig, { global_enabled: true }))
  const admin = await createTestUser({ administrator: true })
  const { id } = admin
  const { classifierId, postId } = await createClassifierFixture()
  const promptVersionId = await createEvalPrompt(classifierId, provider)
  const evalSetId = await createEvalSet(await loadEvalJobActor(id), {
    classifierId,
    communityId: null,
    graderKind,
  })
  onTestFinished(async () => {
    await removeEvalSet(evalSetId)
  })
  const caseId = await addEvalCase(await loadEvalJobActor(id), {
    evalSetId,
    source:
      custom || graderKind === 'story_choice'
        ? { kind: 'custom', title: 'Sample', body: 'Frozen input' }
        : { kind: 'post', id: postId },
    priority: 'medium',
    required,
    expectedLabels: ['a'],
    candidates: [{ key: 'a', title: 'Frozen topic', body: 'original text' }],
  })
  const request = { evalSetId, promptVersionIds: [promptVersionId] }
  async function history() {
    const { results } = await listEvalRuns(await loadEvalJobActor(id), evalSetId)
    expect(results).toHaveLength(1)
    const run = results[0]!
    const attempts = await listEvalAttempts(await loadEvalJobActor(id), {
      evalSetId,
      runId: run.id,
      promptVersionId,
      caseId,
    })
    return { run, attempts: attempts.results }
  }
  return { admin, id, postId, caseId, request, history, classifierId }
}

export function response(provider: 'openai' | 'anthropic' = 'anthropic') {
  return {
    provider,
    transport: 'direct',
    model: provider === 'openai' ? 'gpt-6-luna' : 'claude-haiku-5-5',
    responseId: randomUUID(),
    serviceTier: provider === 'openai' ? 'default' : 'standard',
    usage: {
      inputTokens: 100,
      outputTokens: 20,
      cacheReadTokens: 0,
      cacheWrite5mTokens: 0,
      cacheWrite1hTokens: 0,
      reasoningOutputTokens: 0,
    },
    output: { scores: [{ key: 'a', probability: 0.9 }] },
  }
}

export function setupBatch(
  custom = false,
  provider: 'anthropic' | 'gemini' | 'openai' = 'anthropic',
  required = false,
) {
  return setup(custom, provider === 'gemini' ? 'flash' : provider, required, 'story_choice')
}
export function storyResponse(provider: 'anthropic' | 'openai' = 'anthropic') {
  return {
    ...response(provider),
    output: {
      scores: [
        { key: 'a', probability: 0.9 },
        { key: 'none', probability: 0.1 },
      ],
    },
  }
}
