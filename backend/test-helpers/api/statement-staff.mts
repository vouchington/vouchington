import { loadEvalJobActor } from '../../services/evals/authorization.mts'
import { addEvalCase } from '../../services/evals/cases.mts'
import { createEvalSet } from '../../services/evals/sets.mts'
import type { PrivateUser } from '../../services/users/types.mts'
import { seedMoment } from '@voucha/test-helpers/data-stores/psql/classifier-comparison-seeding'
import { createClassifierFixture } from '@voucha/test-helpers/data-stores/psql/classifiers'
import { completedRun } from '@voucha/test-helpers/data-stores/psql/eval-runs'

export async function staffPaths(user: PrivateUser): Promise<Record<string, string>> {
  const fixture = await createClassifierFixture()
  await fixture.activateClassifierConfigurations()
  const { classifierId, topicCandidateId: candidateId, promptVersionId } = fixture
  const actor = await loadEvalJobActor(user.id)
  const evalSetId = await createEvalSet(actor, {
    classifierId,
    communityId: null,
    graderKind: 'classifier',
  })
  const caseId = await addEvalCase(actor, {
    evalSetId,
    source: { kind: 'custom', title: 'Topic classification', body: 'An article about travel.' },
    candidates: [{ key: candidateId, title: 'Travel', body: 'Does the article discuss travel?' }],
    expectedLabels: [candidateId],
    priority: 'high',
    required: true,
  })
  const bounds = { lower: 0.25, upper: 0.75 }
  const runId = await completedRun(
    user.id,
    evalSetId,
    [{ id: caseId, expected_labels: [candidateId], priority: 'high', required: true }],
    [
      {
        prompt_version_id: promptVersionId,
        provider: 'openai',
        model: 'fixture',
        provider_batch_ids: [],
        is_production_equivalent: true,
        effective_bounds: {
          default: bounds,
          candidates: { [candidateId]: { candidate_id: candidateId, ...bounds } },
        },
      },
    ],
    [
      {
        eval_case_id: caseId,
        prompt_version_id: promptVersionId,
        candidate_scores: { [candidateId]: 0.95 },
      },
    ],
  )
  const classifier = `/api/v1/admin/classifiers/${classifierId}`
  const windowQuery = `from=${seedMoment(-6).toISOString()}&to=${seedMoment(6).toISOString()}`
  const base = `/api/v1/evals/${evalSetId}`
  return {
    '/api/v1/admin/classifiers/:classifierId/candidates': `${classifier}/candidates`,
    '/api/v1/admin/classifiers/:classifierId/candidates/:candidateId/thresholds': `${classifier}/candidates/${candidateId}/thresholds`,
    '/api/v1/admin/classifiers/:classifierId/human-vote-comparison': `${classifier}/human-vote-comparison?${windowQuery}`,
    '/api/v1/evals/:setId/cases': `${base}/cases`,
    '/api/v1/evals/:setId/runs': `${base}/runs`,
    '/api/v1/evals/:setId/runs/:runId': `${base}/runs/${runId}`,
    '/api/v1/evals/:setId/runs/:runId/:promptId/thresholds': `${base}/runs/${runId}/${promptVersionId}/thresholds?candidateId=${candidateId}`,
  }
}
