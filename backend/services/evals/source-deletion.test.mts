import { describe, expect, it, onTestFinished } from 'vitest'
import { createClassifierFixtureData } from '../../test-helpers/data-stores/psql/classifier-fixture-data.mts'
import {
  readEvalAdmission,
  readStoredEvalCase,
  setEvalSourceDeletedDaysAgo,
} from '../../test-helpers/data-stores/psql/eval-cases.mts'
import { removeEvalSet } from '../../test-helpers/data-stores/psql/eval-runs.mts'
import { comparison } from '../../test-helpers/entities/eval-comparison.mts'
import { setTestItemStoryId } from '../../test-helpers/entities/stories.mts'
import { addEvalCaseWithStoryPost } from '../eval-runner/story-post-cases.mts'
import { loadEvalJobActor } from './authorization.mts'
import { getEvalCasesForRun, listEvalCases } from './case-reads.mts'
import { listEvalSets } from './management.mts'
import { evalRunDetail } from './results.mts'
import { listEvalAttempts, recordEvalRun } from './runs.mts'
import { createEvalSet } from './sets.mts'

async function sourcedCase(kind: 'post' | 'rss' | 'story') {
  const base = await comparison(kind === 'story' ? 'custom' : kind)
  const actor = await loadEvalJobActor(base.id)
  if (kind !== 'story') {
    return { ...base, actor, source: { kind, id: base.sourceId } }
  }
  const fixture = await createClassifierFixtureData()
  await setTestItemStoryId(fixture.rssFeedItemId, fixture.storyId)
  const evalSetId = await createEvalSet(actor, {
    classifierId: fixture.classifierId,
    communityId: null,
    graderKind: 'story_post',
  })
  onTestFinished(async () => {
    await removeEvalSet(evalSetId)
  })
  const caseId = await addEvalCaseWithStoryPost(actor, {
    evalSetId,
    source: { kind, id: fixture.storyId },
    expectedLabels: [],
    priority: 'critical',
    required: true,
  })
  return {
    ...base,
    actor,
    evalSetId,
    caseId,
    promptVersionId: fixture.promptVersionId,
    run: {
      ...base.run,
      eval_set_id: evalSetId,
      planned_cases: [{ ...base.run.planned_cases[0]!, id: caseId, expected_labels: [] }],
      arms: [{ ...base.arm, prompt_version_id: fixture.promptVersionId }],
    },
    attempt: { ...base.attempt, eval_case_id: caseId, prompt_version_id: fixture.promptVersionId },
    source: { kind, id: fixture.storyId },
  }
}

const redacted = '[source deleted]'

describe('eval readers of a deleted source before repair', () => {
  it.each(['post', 'rss', 'story'] as const)(
    'redacts and then retires a case whose %s is deleted',
    async kind => {
      const { actor, evalSetId, caseId, promptVersionId, run, attempt, source } =
        await sourcedCase(kind)
      const text = { raw_output: { quote: 'Quoted' }, grader_detail: { code: 'quoted_source' } }
      const runId = await recordEvalRun(actor, { ...run, byo_key_id: null }, [
        { ...attempt, ...text, error_kind: 'grader', passed: null },
      ])
      const attempts = () => listEvalAttempts(actor, { evalSetId, runId, promptVersionId, caseId })
      const detail = () => evalRunDetail(actor, evalSetId, runId)
      const cases = async () => (await listEvalCases(actor, evalSetId)).results
      const counts = async () =>
        (await listEvalSets(actor, null, undefined, { setId: evalSetId })).results[0]
      const replayed = async () =>
        (await getEvalCasesForRun(evalSetId, [caseId], 'platform')).map(row => row.id)
      const admitted = async () => (await readEvalAdmission(evalSetId)).ids

      expect((await attempts()).results).toMatchObject([text])
      expect((await detail()).labels[caseId]).not.toBe(redacted)
      expect((await detail()).failures).toEqual(['grader · quoted_source'])
      expect(await cases()).toMatchObject([{ source_deleted_at: null }])

      await setEvalSourceDeletedDaysAgo(source, 30)
      expect((await readStoredEvalCase(caseId))?.fixture).toMatchObject({
        source_deleted_at: null,
      })
      expect((await attempts()).results).toMatchObject([
        { raw_output: redacted, grader_detail: redacted },
      ])
      expect((await detail()).labels[caseId]).toBe(redacted)
      expect((await detail()).failures).toEqual(['grader'])
      expect(await cases()).toMatchObject([
        {
          source_deleted_at: expect.any(Date),
          input_snapshot: { title: redacted, body: redacted },
          candidate_snapshot: [],
          skip_reason: null,
        },
      ])
      expect(await counts()).toMatchObject({ case_count: 1, skipped_case_count: 0 })
      expect(await replayed()).toEqual([caseId])
      expect(await admitted()).toEqual([caseId])

      await setEvalSourceDeletedDaysAgo(source, 91)
      expect(await cases()).toMatchObject([{ skip_reason: 'source_deleted' }])
      expect(await counts()).toMatchObject({ case_count: 0, skipped_case_count: 1 })
      expect(await replayed()).toEqual([])
      expect(await admitted()).toEqual([])
      expect((await readEvalAdmission(evalSetId)).leftOutByRuleAction).toBe(false)
    },
  )
})
