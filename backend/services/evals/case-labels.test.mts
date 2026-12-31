import { describe, expect, it, onTestFinished } from 'vitest'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import { createClassifierFixture } from '../../test-helpers/data-stores/psql/classifiers.mts'
import { readStoredEvalCase } from '../../test-helpers/data-stores/psql/eval-cases.mts'
import { createTestUser } from '../../test-helpers/entities/users.mts'
import { updateEvalCaseExpectedLabels } from './case-labels.mts'
import { addEvalCase } from './cases.mts'
import { evalConfig } from './config.mts'
import { archiveEvalCase, archiveEvalSet } from './management.mts'
import { createEvalSet } from './sets.mts'

describe('eval case expected labels', () => {
  it('updates active cases and rejects archived cases or archived sets', async () => {
    onTestFinished(overrideDynamicConfigFieldsForTest(evalConfig, { global_enabled: true }))
    const admin = await createTestUser({ administrator: true })
    const { storyClassifierId } = await createClassifierFixture()
    const evalSetId = await createEvalSet(admin, {
      classifierId: storyClassifierId,
      communityId: null,
      graderKind: 'story_choice',
    })

    const candidates = [
      {
        key: 'story:s1',
        title: 'S1',
        body: 'Story one',
        candidateKind: 'story' as const,
        storyId: 's1',
      },
      {
        key: 'story:s2',
        title: 'S2',
        body: 'Story two',
        candidateKind: 'story' as const,
        storyId: 's2',
      },
    ]
    const case1 = await addEvalCase(admin, {
      evalSetId,
      source: { kind: 'custom', title: 'Case 1', body: 'Case 1' },
      candidates,
      expectedLabels: ['story:s1'],
      priority: 'high',
      required: true,
    })
    const case2 = await addEvalCase(admin, {
      evalSetId,
      source: { kind: 'custom', title: 'Case 2', body: 'Case 2' },
      candidates,
      expectedLabels: ['story:s1'],
      priority: 'medium',
      required: false,
    })

    await updateEvalCaseExpectedLabels(admin, evalSetId, case1, ['none'])
    expect((await readStoredEvalCase(case1))?.fixture).toMatchObject({
      expected_labels: ['none'],
    })

    await archiveEvalCase(admin, evalSetId, case1)
    await expect(
      updateEvalCaseExpectedLabels(admin, evalSetId, case1, ['story:s1']),
    ).rejects.toMatchObject({
      status: 404,
      message: 'Eval case unavailable',
    })
    expect((await readStoredEvalCase(case1))?.fixture).toMatchObject({
      expected_labels: ['none'],
    })

    await archiveEvalSet(admin, evalSetId)
    await expect(
      updateEvalCaseExpectedLabels(admin, evalSetId, case2, ['none']),
    ).rejects.toMatchObject({
      status: 404,
      message: 'Eval set unavailable',
    })
    expect((await readStoredEvalCase(case2))?.fixture).toMatchObject({
      expected_labels: ['story:s1'],
    })
  })

  it('rejects invalid, duplicate, or blank classifier candidate inputs in addEvalCase', async () => {
    onTestFinished(overrideDynamicConfigFieldsForTest(evalConfig, { global_enabled: true }))
    const admin = await createTestUser({ administrator: true })
    const { classifierId, storyClassifierId } = await createClassifierFixture()
    const evalSetId = await createEvalSet(admin, {
      classifierId,
      communityId: null,
      graderKind: 'classifier',
    })
    const base = {
      evalSetId,
      source: { kind: 'custom', title: 'Title', body: 'Body' } as const,
      expectedLabels: ['topic'],
      priority: 'high' as const,
      required: true,
    }
    for (const candidates of [
      [{ key: 'bad key', title: 'T', body: 'B' }],
      [
        { key: 'dup', title: 'A', body: 'A?' },
        { key: 'dup', title: 'B', body: 'B?' },
      ],
      [{ key: 'ok', title: ' ', body: '' }],
    ]) {
      await expect(addEvalCase(admin, { ...base, candidates })).rejects.toMatchObject({
        status: 422,
      })
    }
    await expect(
      addEvalCase(admin, {
        ...base,
        expectedLabels: [],
        candidates: [{ key: 'none', title: 'T', body: 'B' }],
      }),
    ).rejects.toMatchObject({ status: 422 })
    const choiceSetId = await createEvalSet(admin, {
      classifierId: storyClassifierId,
      communityId: null,
      graderKind: 'classifier',
    })
    const choiceBase = { ...base, evalSetId: choiceSetId, expectedLabels: [] }
    await expect(
      addEvalCase(admin, {
        ...choiceBase,
        candidates: [{ key: 'none', title: 'T', body: 'B' }],
      }),
    ).rejects.toMatchObject({ status: 422 })
    await expect(
      addEvalCase(admin, { ...choiceBase, candidates: [{ key: 'a', title: 'T', body: 'B' }] }),
    ).resolves.toEqual(expect.any(String))
  })
})
