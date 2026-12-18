import { loadEvalJobActor } from '../../services/evals/authorization.mts'
import { onTestFinished } from 'vitest'
import { randomUUID } from 'node:crypto'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import { createClassifierFixture } from '../data-stores/psql/classifiers.mts'
import { createTestUser } from './users.mts'
import { setEvalRssSource } from '../data-stores/psql/eval-cases.mts'
import { insertTestPost } from './posts.mts'
import { addEvalCase } from '../../services/evals/cases.mts'
import { createEvalSet } from '../../services/evals/sets.mts'
import { evalConfig } from '../../services/evals/config.mts'
const quote = 'Quoted source text'

export async function comparison(kind: 'post' | 'rss' | 'custom' = 'custom') {
  onTestFinished(
    overrideDynamicConfigFieldsForTest(evalConfig, { global_enabled: true, runs_per_set: 2 }),
  )
  const admin = await createTestUser({ administrator: true })
  const { id } = admin
  const { classifierId, promptVersionId, storyPromptVersionId, rssFeedItemId } =
    await createClassifierFixture()
  const evalSetId = await createEvalSet(await loadEvalJobActor(id), {
    classifierId,
    communityId: null,
    graderKind: 'classifier',
  })
  if (kind === 'rss') await setEvalRssSource(rssFeedItemId, { title: quote })
  const sourceId =
    kind === 'post'
      ? await insertTestPost({
          createdById: id,
          slug: randomUUID(),
          title: quote,
          markdown: quote,
          privacy: 'private',
          broadcast: 'followers',
        })
      : rssFeedItemId
  const caseId = await addEvalCase(await loadEvalJobActor(id), {
    evalSetId,
    source: kind === 'custom' ? { kind, title: 'Example', body: 'Input' } : { kind, id: sourceId },
    expectedLabels: ['yes'],
    priority: 'critical',
    required: true,
  })
  const arm = {
    prompt_version_id: promptVersionId,
    provider: 'openai' as const,
    model: 'resolved-model',
    provider_batch_ids: ['batch'],
    is_production_equivalent: false,
  }
  const run = {
    eval_set_id: evalSetId,
    attempts_per_arm: 3,
    is_complete_suite: false,
    planned_cases: [
      { id: caseId, expected_labels: ['yes'], priority: 'critical' as const, required: true },
    ],
    status: 'completed' as const,
    byo_key_id: randomUUID(),
    agent_cost_microunits: 42,
    judge_cost_microunits: 2,
    arms: [arm],
  }
  const attempt = {
    prompt_version_id: promptVersionId,
    eval_case_id: caseId,
    attempt_number: 1,
    raw_output: { label: 'yes' },
    candidate_scores: { yes: 0.72, no: 0.28 },
    passed: true,
    error_kind: null,
    grader_detail: { match: true },
    cost_microunits: 14,
  }
  return {
    quote,
    admin,
    classifierId,
    sourceId,
    id,
    evalSetId,
    caseId,
    promptVersionId,
    storyPromptVersionId,
    run,
    arm,
    attempt,
  }
}
