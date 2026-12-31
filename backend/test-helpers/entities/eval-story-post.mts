import { randomUUID } from 'node:crypto'
import { evalConfig } from '../../services/evals/config.mts'
import { overrideDynamicConfigFieldsForTest } from '../dynamic-config.mts'
import { createTestUser } from './users.mts'
import { removeEvalSet } from '../data-stores/psql/eval-runs.mts'
import {
  createStoryPostTestClassifier,
  removeStoryPostTestClassifier,
} from '../data-stores/psql/eval-runner-story-post.mts'
import { onTestFinished } from 'vitest'
import { createEvalSet } from '../../services/evals/sets.mts'
import { addEvalCaseWithStoryPost } from '../../services/eval-runner/story-post-cases.mts'

export async function createStoryPostSuite(
  provider: 'anthropic' | 'openai' | 'gemini' = 'anthropic',
) {
  onTestFinished(overrideDynamicConfigFieldsForTest(evalConfig, { global_enabled: true }))
  const admin = await createTestUser({ administrator: true })
  const { classifierId, promptVersionId } = await createStoryPostTestClassifier(
    `story-post-batch-${randomUUID()}`,
    provider,
  )
  const evalSetId = await createEvalSet(admin, {
    classifierId,
    communityId: null,
    graderKind: 'story_post',
  })
  onTestFinished(async () => {
    await removeEvalSet(evalSetId)
    await removeStoryPostTestClassifier(classifierId, promptVersionId)
  })
  const caseId = await addEvalCaseWithStoryPost(admin, {
    evalSetId,
    source: { kind: 'custom', title: 'City Grid Plan', publishedAt: '2026-10-01T12:00:00Z' },
    expectedLabels: [],
    candidates: [
      {
        key: 'article_1',
        title: 'City Approves Grid Plan',
        body: 'Officials approved a grid upgrade.',
      },
    ],
    priority: 'medium',
    required: false,
  })
  return { admin, classifierId, promptVersionId, evalSetId, caseId }
}
