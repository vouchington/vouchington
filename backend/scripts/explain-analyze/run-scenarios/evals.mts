import { expireEvalCases } from '@services/evals/deletion'
import { randomUUID } from 'node:crypto'
import { createTestUser } from '@voucha/test-helpers/entities/users'
import assert from 'node:assert/strict'
import {
  addEvalCaseWithStoryCandidates,
  addEvalCaseWithTopics,
  applyClassifierEvalThreshold,
  processEvalJob,
  requestEvalRun,
} from '@services/eval-runner'
import { write } from '@data-stores/psql'
import { createEvalSet } from '@services/evals/sets'
import { getEvalCaseIdsForSettlement, listEvalCases } from '@services/evals/case-reads'
import { getEvalCaseForRun, listEvalRuns, loadRunThresholdChart } from '@services/evals'
import { updateEvalCaseExpectedLabels } from '@services/evals/case-labels'
import { captureEvalHistory } from './eval-history.mts'
import { captureStoryPostScenario } from './eval-story-post.mts'
import { evalConfig } from '@services/evals/config'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import { registerScenarioContract } from '../plan-expectations.mts'
import { runAndCapture } from '../run-support.mts'
import {
  classifierComparisonPromptVersions,
  classifierComparisonClassifiers,
  loadClassifierComparisonRssFeedItemId,
} from '../seed-data/classifier-human-vote-comparison.mts'

const SET_COUNT = 128
const ROWS_PER_SET = 50
const PAGE_SIZE = 10

export async function runEvalScenarios(): Promise<void> {
  const restore = overrideDynamicConfigFieldsForTest(evalConfig, {
    admin_enabled: true,
    expiry_batch_size: PAGE_SIZE,
    max_cases: ROWS_PER_SET + 1,
    runs_per_set: ROWS_PER_SET + 1,
  })
  const setIds: string[] = []
  try {
    const admin = await createTestUser({ administrator: true })
    const evalSetId = await createEvalSet(admin.id, {
      classifierId: classifierComparisonClassifiers.community,
      communityId: null,
      graderKind: 'classifier',
    })
    setIds.push(evalSetId)
    await seedEvalCases(setIds, admin.id)
    // Offline plan capture exercises admission without spending a moderator's quota.
    const caseId = await addEvalCaseWithTopics(admin.id, {
      evalSetId,
      source: { kind: 'rss', id: await loadClassifierComparisonRssFeedItemId() },
      expectedLabels: ['technology'],
      candidates: [
        { key: 'technology', title: 'Technology', body: 'Does the article discuss technology?' },
      ],
      priority: 'high',
      required: true,
    })
    await write('/* analyzeEvalCases */ ANALYZE eval_sets, eval_cases')
    await captureEvalCases(evalSetId, caseId, admin.id)
    await captureEvalHistory(setIds, evalSetId, caseId, ROWS_PER_SET, admin.id)
    const {
      results: [latestRun],
    } = await listEvalRuns(admin.id, evalSetId, { limit: 1 })
    assert(latestRun)
    const runChart = await loadRunThresholdChart(admin.id, {
      evalSetId,
      runId: latestRun.id,
      promptVersionId: classifierComparisonPromptVersions.community,
    })
    assert.equal(runChart.precisionFloor, 1)
    assert.equal(runChart.reason, 'insufficient_evidence')
    const missingTarget = await applyClassifierEvalThreshold(admin.id, {
      evalSetId,
      runId: latestRun.id,
      promptVersionId: classifierComparisonPromptVersions.community,
      candidateId: randomUUID(),
      override: { lower: 0.2, upper: 0.8 },
    })
    assert.equal(missingTarget.outcome, 'not_found')
    const jobId = await requestEvalRun(
      admin.id,
      {
        evalSetId,
        promptVersionIds: [classifierComparisonPromptVersions.community],
        pilotCaseId: caseId,
      },
      async () => undefined,
    )
    registerScenarioContract('eval-frozen-input', {
      seededRows: { eval_cases: SET_COUNT * ROWS_PER_SET + 1 },
      expectations: [{ kind: 'maxProcessedRows', relation: 'eval_cases', max: 1 }],
    })
    await runAndCapture(
      'eval-frozen-input',
      () =>
        processEvalJob(jobId, {
          checkCap: async () => null,
          decide: async () => {
            throw new Error('Offline plan capture')
          },
        }),
      undefined,
      'readEvalCasePage',
    )
    const storySetId = await createEvalSet(admin.id, {
      classifierId: classifierComparisonClassifiers.community,
      communityId: null,
      graderKind: 'story_choice',
    })
    setIds.push(storySetId)
    const storyCaseId = await addEvalCaseWithStoryCandidates(admin.id, {
      evalSetId: storySetId,
      source: { kind: 'custom', title: 'Incoming item', body: 'Story event' },
      expectedLabels: ['story:s1'],
      candidates: [{ key: 'story:s1', title: 'Candidate story', body: 'Story details' }],
      priority: 'medium',
      required: false,
    })
    await updateEvalCaseExpectedLabels(admin.id, storySetId, storyCaseId, ['none'])
    registerScenarioContract('eval-case-expiry', {
      seededRows: { eval_cases: SET_COUNT * ROWS_PER_SET + 1 },
      expectations: [
        {
          kind: 'usesIndexes',
          indexes: ['idx_eval_cases__expiry'],
          noSort: true,
          maxRows: PAGE_SIZE,
        },
      ],
    })
    await runAndCapture('eval-case-expiry', expireEvalCases, undefined, 'expireEvalCases')
    await captureStoryPostScenario(admin.id, id => setIds.push(id))
  } finally {
    restore()
    await write('/* clearEvalScenarios */ DELETE FROM eval_sets WHERE id = ANY($1::uuid[])', [
      setIds,
    ])
  }
}

// Interleave unrelated suites so a reverse primary-key walk cannot cheaply serve a single suite.
async function seedEvalCases(setIds: string[], actorId: string) {
  const { rows } = await write<{ id: string }>(
    `/* seedEvalSets */
     INSERT INTO eval_sets (classifier_id, community_id, grader_kind, created_by_id)
     SELECT $1, $2, 'classifier', $3 FROM generate_series(1, $4::integer)
     RETURNING id`,
    [classifierComparisonClassifiers.community, null, actorId, SET_COUNT - 1],
  )
  setIds.push(...rows.map(row => row.id))
  await write(
    `/* seedEvalCases */
     INSERT INTO eval_cases (eval_set_id, input_snapshot, source_visibility, expected_labels,
       priority, is_required, added_by_id)
     SELECT suite.id, jsonb_build_object('title', 'Release ' || n, 'body', 'Community news'),
       'custom', ARRAY['technology'], 'medium', false, $3
     FROM generate_series(1, $2::integer) n CROSS JOIN unnest($1::uuid[]) suite(id)
     ORDER BY n, suite.id`,
    [setIds, ROWS_PER_SET, actorId],
  )
}

async function captureEvalCases(evalSetId: string, caseId: string, actorId: string) {
  const seededRows = { eval_sets: SET_COUNT, eval_cases: SET_COUNT * ROWS_PER_SET + 1 }
  registerScenarioContract('eval-case-page', {
    seededRows,
    expectations: [
      {
        kind: 'usesIndexes',
        indexes: ['uq_eval_cases__set_id'],
        noSort: true,
        maxRows: PAGE_SIZE + 1,
      },
    ],
  })
  await runAndCapture(
    'eval-case-page',
    async () => {
      const page = await listEvalCases(actorId, evalSetId, { before: caseId, limit: PAGE_SIZE })
      assert.equal(page.results.length, PAGE_SIZE)
      assert.equal(page.has_next_page, true)
    },
    undefined,
    'listEvalCases',
  )
  registerScenarioContract('eval-runner-case', {
    seededRows,
    expectations: [{ kind: 'maxProcessedRows', relation: 'eval_cases', max: 1 }],
  })
  await runAndCapture(
    'eval-runner-case',
    () => getEvalCaseForRun(evalSetId, caseId, 'platform'),
    undefined,
    'readEvalCasePage',
  )
  registerScenarioContract('eval-settlement-case', {
    seededRows,
    expectations: [{ kind: 'maxProcessedRows', relation: 'eval_cases', max: 1 }],
  })
  await runAndCapture(
    'eval-settlement-case',
    () => getEvalCaseIdsForSettlement(evalSetId, [caseId], 'platform'),
    undefined,
    'readEvalCasePage',
  )
}
