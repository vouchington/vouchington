import { describe, expect, it, onTestFinished } from 'vitest'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import { createClassifierFixture } from '../../test-helpers/data-stores/psql/classifiers.mts'
import { readStoredEvalCase } from '../../test-helpers/data-stores/psql/eval-cases.mts'
import { createTestUser } from '../../test-helpers/entities/users.mts'
import { updateEvalCaseExpectedLabels } from './case-labels.mts'
import { addEvalCase, createEvalSet } from './cases.mts'
import { evalConfig } from './config.mts'
import { archiveEvalCase, archiveEvalSet } from './management.mts'

describe('eval case expected labels', () => {
  it('updates active cases and rejects archived cases or archived sets', async () => {
    onTestFinished(overrideDynamicConfigFieldsForTest(evalConfig, { admin_enabled: true }))
    const admin = await createTestUser({ administrator: true })
    const { storyClassifierId } = await createClassifierFixture()
    const evalSetId = await createEvalSet(admin.id, {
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
    const case1 = await addEvalCase(admin.id, {
      evalSetId,
      source: { kind: 'custom', title: 'Case 1', body: 'Case 1' },
      candidates,
      expectedLabels: ['story:s1'],
      priority: 'high',
      required: true,
    })
    const case2 = await addEvalCase(admin.id, {
      evalSetId,
      source: { kind: 'custom', title: 'Case 2', body: 'Case 2' },
      candidates,
      expectedLabels: ['story:s1'],
      priority: 'medium',
      required: false,
    })

    await updateEvalCaseExpectedLabels(admin.id, evalSetId, case1, ['none'])
    expect((await readStoredEvalCase(case1))?.fixture).toMatchObject({
      expected_labels: ['none'],
    })

    await archiveEvalCase(admin.id, evalSetId, case1)
    await expect(
      updateEvalCaseExpectedLabels(admin.id, evalSetId, case1, ['story:s1']),
    ).rejects.toMatchObject({
      status: 404,
      message: 'Eval case unavailable',
    })
    expect((await readStoredEvalCase(case1))?.fixture).toMatchObject({
      expected_labels: ['none'],
    })

    await archiveEvalSet(admin.id, evalSetId)
    await expect(
      updateEvalCaseExpectedLabels(admin.id, evalSetId, case2, ['none']),
    ).rejects.toMatchObject({
      status: 404,
      message: 'Eval set unavailable',
    })
    expect((await readStoredEvalCase(case2))?.fixture).toMatchObject({
      expected_labels: ['story:s1'],
    })
  })
})
