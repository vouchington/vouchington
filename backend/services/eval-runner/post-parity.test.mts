import { toClassifierQuestions } from '@agents/classifiers/bindings'
import { prepareEvalDecision } from './decisions.mts'
import { prepareEvalRequest } from './execution.mts'
import { randomUUID } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import {
  POST_CLASSIFIER_ACTION_POLICY_REVISION,
  POST_CLASSIFIER_MODEL_NAME,
  POST_CLASSIFIER_MODEL_PROVIDER,
  POST_CLASSIFIER_POLICY_PROMPT,
  POST_CLASSIFIER_PROMPT,
  POST_CLASSIFIER_REMOTE_QUESTIONS,
} from '@voucha/types/entities/post-classifier'
import { buildPostClassifierInput } from '@agents/post-classifier/classifier-input'

function configuration(): Parameters<typeof buildPostClassifierInput>[1] {
  return {
    revision: 1,
    actorId: randomUUID(),
    detectorPackageVersion: '0.0.0-test',
    actionPolicyRevision: POST_CLASSIFIER_ACTION_POLICY_REVISION,
    enabledLabels: [{ slug: 'marketplace', kind: 'remote' }],
    local: null,
    remote: {
      classifierId: randomUUID(),
      promptVersionId: randomUUID(),
      prompt: POST_CLASSIFIER_PROMPT,
      modelName: POST_CLASSIFIER_MODEL_NAME,
      modelProvider: POST_CLASSIFIER_MODEL_PROVIDER,
      questions: POST_CLASSIFIER_REMOTE_QUESTIONS.filter(q => q.logicalSlug === 'marketplace').map(
        question => ({
          ...question,
          topicId: randomUUID(),
          candidateId: randomUUID(),
          thresholdId: randomUUID(),
          lower: 0.25,
          upper: 0.75,
        }),
      ),
    },
  }
}

describe('post classifier parity', () => {
  it('matches the production post policy, state and selected questions without repeating the catalog', async () => {
    const config = configuration()
    const post = { id: randomUUID(), title: 'Marketplace', markdown: 'Compare travel benefits.' }
    const production = (await buildPostClassifierInput(post, config))!
    const snapshot = {
      id: randomUUID(),
      input_snapshot: { title: post.title, body: post.markdown },
      candidate_snapshot: config.remote!.questions.map(({ questionId, question }) => ({
        key: questionId,
        title: question,
        body: '',
      })),
      expected_labels: [],
    }
    const decision = await prepareEvalDecision(POST_CLASSIFIER_PROMPT, snapshot)
    expect(decision.questions).toHaveLength(5)
    expect(decision).toEqual({
      state: production.state,
      questions: toClassifierQuestions(production.bindings),
    })
    const json = await prepareEvalRequest(POST_CLASSIFIER_PROMPT, snapshot)
    expect(json.instructions).toContain(POST_CLASSIFIER_POLICY_PROMPT)
    expect(json.instructions).not.toContain('Ordered Noul questions')
    for (const { id, question } of decision.questions)
      expect(json.instructions).toContain(`Candidate ${id}: ${question}`)
  })
})
