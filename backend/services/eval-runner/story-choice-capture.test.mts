import { moderatorEvalsConfig } from '@services/evals/moderator-evals-config'
import { randomUUID } from 'node:crypto'
import { createEvalSet } from '@services/evals/sets'
import { getEvalCaseForRun, listEvalCases } from '@services/evals/case-reads'
import { listEvalAttempts, listEvalRuns } from '@services/evals'
import { updateEvalCaseExpectedLabels } from '@services/evals/case-labels'
import { evalConfig } from '@services/evals/config'
import {
  insertTestCommunityMember,
  insertTestStory,
  setTestItemStoryId,
} from '@voucha/test-helpers'
import { createClassifierFixture } from '@voucha/test-helpers/data-stores/psql/classifiers'
import {
  createStoryClusteringItem,
  makeStoryClusteringVectors,
} from '@voucha/test-helpers/data-stores/psql/classifier-runs/story-clustering-fixture'
import { createEvalPrompt, makeEvalDue } from '@voucha/test-helpers/data-stores/psql/eval-runner'
import { removeEvalSet } from '@voucha/test-helpers/data-stores/psql/eval-runs'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import { response as evalResponse } from '@voucha/test-helpers/entities/eval-worker'
import { createTestUser } from '@voucha/test-helpers/entities/users'
import { createTestRssFeed } from '@voucha/test-helpers/rss-feed-create'
import { describe, expect, it, onTestFinished, vi } from 'vitest'
import type { runEvalDecision } from './decisions.mts'
import { addEvalCaseWithStoryCandidates, processEvalJob, requestEvalRun } from './index.mts'

describe('story choice eval case capture and edits (real PG)', () => {
  it('freezes candidates, defaults expected label from story membership, allows edits, and enforces validation', async () => {
    onTestFinished(
      overrideDynamicConfigFieldsForTest(evalConfig, {
        global_enabled: true,
      }),
    )
    const admin = await createTestUser({ administrator: true })
    const { storyClassifierId, communityId } = await createClassifierFixture()
    onTestFinished(overrideDynamicConfigFieldsForTest(moderatorEvalsConfig, { enabled: true }))
    await insertTestCommunityMember({ communityId, userId: admin.id, role: 'moderator' })
    const evalSetId = await createEvalSet(admin.id, {
      classifierId: storyClassifierId,
      communityId: null,
      graderKind: 'story_choice',
    })
    onTestFinished(async () => {
      await removeEvalSet(evalSetId)
    })

    const { unit, at } = makeStoryClusteringVectors()
    const feed = await createTestRssFeed({})
    const story = await insertTestStory()
    const coMember = await createStoryClusteringItem({
      feedId: feed.id,
      embedding: at(0.9),
      title: 'Co-member article',
    })
    await setTestItemStoryId(coMember.itemId, story.id)
    const clustered = await createStoryClusteringItem({
      feedId: feed.id,
      embedding: unit,
      title: 'Clustered incoming article',
    })
    await setTestItemStoryId(clustered.itemId, story.id)

    const caseId = await addEvalCaseWithStoryCandidates(admin.id, {
      evalSetId,
      source: { kind: 'rss', id: clustered.itemId },
      priority: 'medium',
      required: false,
    })

    // Adding a closer standalone item afterward does not alter the frozen slate.
    const laterCloser = await createStoryClusteringItem({
      feedId: feed.id,
      embedding: at(0.99),
      title: 'Later closer article',
    })
    const {
      results: [stored],
    } = await listEvalCases(admin.id, evalSetId)
    expect(stored!.id).toBe(caseId)
    expect(stored!.expected_labels).toEqual([`story:${story.id}`])
    expect(stored!.candidate_snapshot.map(c => c.key)).toEqual([`story:${story.id}`])
    expect(stored!.candidate_snapshot[0]?.title).toBe('Co-member article')
    expect(JSON.stringify(stored)).not.toContain(laterCloser.itemId)

    // Admin can override at creation or edit expected_labels afterward, and invalid edits fail.
    await updateEvalCaseExpectedLabels(admin.id, evalSetId, caseId, ['none'])
    expect((await getEvalCaseForRun(evalSetId, caseId, 'platform')).expected_labels).toEqual([
      'none',
    ])
    await expect(
      updateEvalCaseExpectedLabels(admin.id, evalSetId, caseId, ['story:unknown']),
    ).rejects.toMatchObject({ status: 400 })
    await expect(
      updateEvalCaseExpectedLabels(admin.id, evalSetId, caseId, []),
    ).rejects.toMatchObject({ status: 400 })

    const overridden = await addEvalCaseWithStoryCandidates(admin.id, {
      evalSetId,
      source: { kind: 'rss', id: clustered.itemId },
      expectedLabels: ['none'],
      priority: 'low',
      required: false,
    })
    expect((await getEvalCaseForRun(evalSetId, overridden, 'platform')).expected_labels).toEqual([
      'none',
    ])

    // Validation rejections: community set, post source, manual candidates on RSS, 0 neighbors.
    await expect(
      createEvalSet(admin.id, {
        classifierId: storyClassifierId,
        communityId,
        graderKind: 'story_choice',
      }),
    ).rejects.toMatchObject({ status: 400 })
    await expect(
      addEvalCaseWithStoryCandidates(admin.id, {
        evalSetId,
        source: { kind: 'post', id: randomUUID() },
        expectedLabels: ['none'],
        priority: 'low',
        required: false,
      }),
    ).rejects.toMatchObject({ status: 400 })
    await expect(
      addEvalCaseWithStoryCandidates(admin.id, {
        evalSetId,
        source: { kind: 'rss', id: clustered.itemId },
        candidates: [{ key: 'story:x', title: 'Manual', body: '' }],
        priority: 'low',
        required: false,
      }),
    ).rejects.toMatchObject({ status: 400 })

    const isolated = await createStoryClusteringItem({
      feedId: feed.id,
      embedding: makeStoryClusteringVectors().unit,
      title: 'Isolated item',
    })
    await expect(
      addEvalCaseWithStoryCandidates(admin.id, {
        evalSetId,
        source: { kind: 'rss', id: isolated.itemId },
        priority: 'low',
        required: false,
      }),
    ).rejects.toMatchObject({ status: 400 })
  })

  it('snapshots expected labels at run admission when a case is edited mid-run', async () => {
    onTestFinished(overrideDynamicConfigFieldsForTest(evalConfig, { global_enabled: true }))
    const admin = await createTestUser({ administrator: true })
    const { storyClassifierId } = await createClassifierFixture()
    const promptVersionId = await createEvalPrompt(storyClassifierId, 'openai', undefined, {
      lower: 0.65,
      upper: 0.95,
    })
    const evalSetId = await createEvalSet(admin.id, {
      classifierId: storyClassifierId,
      communityId: null,
      graderKind: 'story_choice',
    })
    onTestFinished(async () => {
      await removeEvalSet(evalSetId)
    })

    const caseId = await addEvalCaseWithStoryCandidates(admin.id, {
      evalSetId,
      source: { kind: 'custom', title: 'Incoming custom', body: 'Body text' },
      expectedLabels: ['story:s1'],
      candidates: [
        {
          key: 'story:s1',
          title: 'Candidate story',
          body: 'Candidate body',
          candidateKind: 'story',
          storyId: 's1',
        },
      ],
      priority: 'high',
      required: true,
    })

    const decide = vi.fn<typeof runEvalDecision>(async () => ({
      result: {
        ...evalResponse('openai'),
        output: {
          scores: [
            { key: 'story:s1', probability: 0.8 },
            { key: 'none', probability: 0.2 },
          ],
        },
      },
    }))
    const deps = { decide, checkCap: async () => null }

    const job1 = await requestEvalRun(admin.id, {
      evalSetId,
      promptVersionIds: [promptVersionId],
      attempts: 3,
    })
    await processEvalJob(job1, deps)
    await updateEvalCaseExpectedLabels(admin.id, evalSetId, caseId, ['none'])
    await makeEvalDue(job1)
    await processEvalJob(job1, deps)

    const { results: runsAfterFirst } = await listEvalRuns(admin.id, evalSetId)
    const run1Attempts = await listEvalAttempts(admin.id, {
      evalSetId,
      runId: runsAfterFirst[0]!.id,
      promptVersionId,
      caseId,
    })
    expect(run1Attempts.results).toHaveLength(3)
    expect(
      run1Attempts.results.map(a => [a.passed, (a.grader_detail as { expected: string }).expected]),
    ).toEqual([
      [true, 'story:s1'],
      [true, 'story:s1'],
      [true, 'story:s1'],
    ])

    const job2 = await requestEvalRun(admin.id, {
      evalSetId,
      promptVersionIds: [promptVersionId],
      attempts: 3,
    })
    await processEvalJob(job2, deps)
    await makeEvalDue(job2)
    await processEvalJob(job2, deps)

    const { results: runsAfterSecond } = await listEvalRuns(admin.id, evalSetId)
    const run2 = runsAfterSecond.find(r => r.id !== runsAfterFirst[0]!.id)!
    const run2Attempts = await listEvalAttempts(admin.id, {
      evalSetId,
      runId: run2.id,
      promptVersionId,
      caseId,
    })
    expect(run2Attempts.results[0]).toMatchObject({
      passed: false,
      grader_detail: { expected: 'none' },
    })
  })

  it('requires explicit expectedLabels when currentStoryId is absent from the captured slate', async () => {
    onTestFinished(overrideDynamicConfigFieldsForTest(evalConfig, { global_enabled: true }))
    const admin = await createTestUser({ administrator: true })
    const { storyClassifierId } = await createClassifierFixture()
    const evalSetId = await createEvalSet(admin.id, {
      classifierId: storyClassifierId,
      communityId: null,
      graderKind: 'story_choice',
    })
    onTestFinished(async () => {
      await removeEvalSet(evalSetId)
    })

    const { unit, at } = makeStoryClusteringVectors()
    const feed = await createTestRssFeed({})
    const soloStory = await insertTestStory()
    await createStoryClusteringItem({
      feedId: feed.id,
      embedding: at(0.9),
      title: 'Nearby standalone item',
    })
    const soloMember = await createStoryClusteringItem({
      feedId: feed.id,
      embedding: unit,
      title: 'Sole story member',
    })
    await setTestItemStoryId(soloMember.itemId, soloStory.id)

    await expect(
      addEvalCaseWithStoryCandidates(admin.id, {
        evalSetId,
        source: { kind: 'rss', id: soloMember.itemId },
        priority: 'medium',
        required: false,
      }),
    ).rejects.toMatchObject({ status: 400 })

    const caseId = await addEvalCaseWithStoryCandidates(admin.id, {
      evalSetId,
      source: { kind: 'rss', id: soloMember.itemId },
      expectedLabels: ['none'],
      priority: 'medium',
      required: false,
    })
    expect((await getEvalCaseForRun(evalSetId, caseId, 'platform')).expected_labels).toEqual([
      'none',
    ])
  })
})
